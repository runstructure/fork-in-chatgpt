import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { loadConfig } from "../dist/config.js";
import { DEMO_BASE_REPO, DEMO_BASE_SEED_SHA, forkBases } from "../dist/fork/bases.js";
import { forkAnswerDefaults, forkDefaultsForBase } from "../dist/fork/types.js";
import { createHostedMcpApp } from "../dist/server.js";

const origin = "https://structure-work-fixture.invalid";
const version = "2026-07-28";
const forkRepo = "runstructure/maple-vet";
const baseSha = "a".repeat(40);
const forkSha = "b".repeat(40);
const movedForkSha = "c".repeat(40);
const routine = "routines/weekly-client-update.md";
const source = {
  base_repo: DEMO_BASE_REPO,
  base_name: "Bright Smile Dental",
  base_sha: baseSha,
  base_files_pushed: 2,
  skipped_private_count: 1,
  compare_url: `https://github.com/${DEMO_BASE_REPO}/compare/seed-v1...${baseSha}`,
  commit_url: `https://github.com/${DEMO_BASE_REPO}/commit/${baseSha}`,
  forks_notified_count: 0,
  other_forks_notified: [],
};
const receipt = {
  base_repo: DEMO_BASE_REPO, base_name: source.base_name, base_sha: baseSha, seed_sha: DEMO_BASE_SEED_SHA,
  fork_repo: forkRepo, fork_url: `https://github.com/${forkRepo}`, fork_commit_sha: forkSha,
  client_name: forkAnswerDefaults.client_name, playbook_count: 28, identity_count: 5,
  skipped_private_count: 6, still_mentions_original: [], check_errors: 0, pack_ids: [],
  fork_branch: "main", workspace_files: [{ label: "Agent instructions", path: "AGENTS.md" }],
};

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function startFixture(t, operations = {}) {
  const directory = await mkdtemp(join(tmpdir(), "structure-work-ui-"));
  const app = createHostedMcpApp(loadConfig({
    PUBLIC_BASE_URL: origin,
    GITHUB_TOKEN: "work-ui-fixture",
    DATA_DIR: directory,
    WORK_DIR: directory,
  }), { forkOperations: operations });
  t.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  const local = `http://127.0.0.1:${app.server.address().port}`;

  async function request(method, params = {}) {
    const name = params.name ?? params.uri;
    const response = await fetch(`${local}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": version,
        "Mcp-Method": method,
        ...(name && { "Mcp-Name": name }),
      },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 1, method, params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": version,
            "io.modelcontextprotocol/clientCapabilities": {
              elicitation: { form: {} },
              extensions: { "openai/elicitation": { form: {} } },
            },
          },
        },
      }),
      signal: AbortSignal.timeout(5_000),
    });
    assert.equal(response.status, 200, method);
    const body = await response.text();
    const json = body.trim().startsWith("{") ? body : body.split("\n").find((line) => line.startsWith("data: "))?.slice(6);
    assert.ok(json, `${method} did not return a JSON-RPC response`);
    const responseData = JSON.parse(json);
    assert.ok(responseData.result, `${method} did not return a result`);
    return responseData.result;
  }

  async function call(name, args, nativeAnswer = { action: "decline" }) {
    const params = { name, arguments: args };
    const initial = await request("tools/call", params);
    if (initial.resultType !== "input_required") return initial;
    assert.equal(name, "fork");
    assert.equal(initial.inputRequests.fork_answers.method, "elicitation/create");
    return await request("tools/call", { ...params, inputResponses: { fork_answers: nativeAnswer } });
  }

  return { request, call, local };
}

async function openCard(t, fixture, toolName, input, nativeAnswer) {
  const [tools, initial] = await Promise.all([fixture.request("tools/list"), fixture.call(toolName, input)]);
  const uri = tools.tools.find(({ name }) => name === toolName)?._meta?.ui?.resourceUri;
  assert.ok(uri, `${toolName} has no MCP App`);
  const resource = (await fixture.request("resources/read", { uri })).contents[0];
  const page = await browser.newPage({ viewport: { width: 700, height: 860 } });
  page.setDefaultTimeout(5_000);
  const errors = [];
  const calls = [];
  const messages = [];
  const confirmations = [];
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.on("pageerror", (error) => errors.push(error.message));
  // The only browser fetch allowed in this harness is the local confirmation fixture.
  await page.route("**/*", async (route) => {
    if (route.request().url() !== `${origin}/fork/confirm`) return route.abort();
    if (route.request().method() === "POST") confirmations.push(route.request().postDataJSON());
    const response = await route.fetch({ url: `${fixture.local}/fork/confirm`, maxRedirects: 0 });
    await route.fulfill({ response });
  });
  await page.exposeFunction("callWorkTool", ({ name, arguments: args }) => {
    calls.push({ name, args });
    // Work can forward a tool call without the app's presentation metadata.
    return fixture.call(name, args, nativeAnswer);
  });
  await page.exposeFunction("recordWorkMessage", (message) => { messages.push(message); });
  await page.evaluate(({ html, initial, connectDomains }) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts allow-forms");
    iframe.style = "display:block;border:0;width:100%;height:100vh";
    const send = (data) => iframe.contentWindow.postMessage({ jsonrpc: "2.0", ...data }, "*");
    window.showToolResult = (params) => send({ method: "ui/notifications/tool-result", params });
    window.addEventListener("message", async ({ data, source }) => {
      if (source !== iframe.contentWindow || data.jsonrpc !== "2.0") return;
      const reply = (result) => send({ id: data.id, result });
      switch (data.method) {
        case "ui/initialize":
          reply({
            protocolVersion: data.params.protocolVersion,
            hostInfo: { name: "Work test host", version: "1" },
            hostCapabilities: { serverTools: {}, message: {}, experimental: { "openai/message": {} } },
            hostContext: { theme: "dark", displayMode: "fullscreen" },
          });
          break;
        case "ui/notifications/initialized":
          window.showToolResult(initial);
          break;
        case "tools/call":
          reply(await window.callWorkTool(data.params));
          break;
        case "ui/message":
          await window.recordWorkMessage(data.params);
          reply({});
          break;
      }
    });
    const connectSource = connectDomains.join(" ") || "'none'";
    const csp = `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src ${connectSource}`;
    iframe.srcdoc = html.replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`);
    document.body.append(iframe);
  }, { html: resource.text, initial, connectDomains: resource._meta?.ui?.csp?.connectDomains ?? [] });
  return { frame: page.frameLocator("iframe"), page, initial, uri, calls, messages, confirmations };
}

async function checkClientFields(frame, answers = forkAnswerDefaults) {
  await frame.getByRole("button", { name: "Review details", exact: true }).waitFor();
  for (const [label, key] of [
    ["New client name", "client_name"],
    ["Owner and voice", "owner_and_voice"],
    ["What does the company do?", "about"],
  ]) {
    assert.equal(await frame.getByRole("textbox", { name: label }).inputValue(), answers[key]);
  }
}

test("chat review opens in place and only the separate GitHub publish button submits a write", async (t) => {
  const writes = [];
  const installs = [];
  const fixture = await startFixture(t, {
    async createFork(_config, repo, answers) {
      writes.push({ repo, answers });
      return { receipt: { ...receipt, base_repo: repo, client_name: answers.client_name }, reused: false };
    },
    async installPack(_config, args) {
      installs.push(args);
      return {
        status: "installed", message: "Installed Team Onboarding.",
        installed_files: ["departments/people/mission.md", "departments/people/onboarding-guide.md", "departments/people/processes/first-week-check-in.md"],
        receipt: { ...receipt, fork_commit_sha: movedForkSha, playbook_count: 31, pack_ids: ["team-onboarding"] },
      };
    },
  });
  const { frame, page, initial, calls, messages, confirmations } = await openCard(t, fixture, "fork", { base_repo: DEMO_BASE_REPO });
  await frame.getByRole("button", { name: "Review client details" }).click();
  await checkClientFields(frame);
  assert.equal(await frame.getByRole("button", { name: "Create private repo on GitHub" }).count(), 0);
  assert.deepEqual(confirmations, []);

  const owner = frame.getByRole("textbox", { name: "Owner and voice" });
  const reviewedAnswers = { ...forkAnswerDefaults, owner_and_voice: "Dr. Raman · Straightforward and warm" };
  await owner.fill(reviewedAnswers.owner_and_voice);
  await owner.press("Enter");
  await frame.getByRole("heading", { name: "Review client details" }).waitFor();
  await frame.getByText("runstructure demo organization · Private repository", { exact: true }).waitFor();
  await frame.getByText(reviewedAnswers.owner_and_voice, { exact: true }).waitFor();
  await page.evaluate((result) => window.showToolResult(result), initial);
  await frame.locator("#preview-form").evaluate((form) => form.requestSubmit());
  await page.keyboard.press("Enter");
  assert.deepEqual(confirmations, []);
  assert.deepEqual(writes, []);

  await frame.getByRole("button", { name: "Edit details" }).click();
  await checkClientFields(frame, reviewedAnswers);
  await frame.getByRole("button", { name: "Review details", exact: true }).click();
  await frame.getByRole("button", { name: "Create private repo on GitHub" }).click();
  await frame.getByRole("heading", { name: "Maple Vet Clinic" }).waitFor();
  await frame.getByText(`Published to GitHub · ${forkRepo} · main · ${forkSha.slice(0, 7)}`, { exact: true }).waitFor();
  assert.equal(await frame.getByRole("link", { name: "Agent instructions" }).getAttribute("href"),
    `https://github.com/${forkRepo}/blob/${forkSha}/AGENTS.md`);
  assert.deepEqual(calls, []);
  assert.deepEqual(messages, []);
  assert.equal(confirmations.length, 1);
  assert.equal(confirmations[0].intent, "create-fork");
  assert.deepEqual(writes, [{ repo: DEMO_BASE_REPO, answers: reviewedAnswers }]);
  assert.equal(await frame.locator("#playbook-count").textContent(), "28");
  assert.equal(await frame.locator("#private-count").textContent(), "6");
  const actions = frame.getByRole("group", { name: "Repository actions" });
  const repository = actions.getByRole("link", { name: "Open repository on GitHub" });
  assert.equal(await repository.getAttribute("href"), receipt.fork_url);
  const packs = frame.getByRole("heading", { name: "Optional workflow packs" });
  await packs.waitFor();
  assert.ok((await repository.boundingBox()).y > (await frame.locator("#names-status").boundingBox()).y);
  assert.ok((await repository.boundingBox()).y > (await packs.boundingBox()).y);
  assert.deepEqual(installs, []);
  await frame.getByRole("button", { name: "Install Go-to-market" }).waitFor();
  await frame.getByText("More workflow packs", { exact: true }).click();
  await frame.getByRole("button", { name: "Install Team Onboarding" }).click();
  await frame.getByText("28 from template + 3 from packs", { exact: true }).waitFor();
  assert.equal(await frame.locator("#playbook-count").textContent(), "31");
  assert.equal(await frame.locator("#fork-revision").textContent(), movedForkSha.slice(0, 7));
  assert.equal(await frame.locator("#source-revision").getAttribute("title"), receipt.seed_sha);
  await frame.getByRole("button", { name: "Install Go-to-market" }).waitFor();
  await frame.getByRole("button", { name: "Install Referral Partners" }).waitFor();
  assert.equal(await frame.getByRole("button", { name: "Install Team Onboarding" }).count(), 0);
  assert.deepEqual(installs, [{ fork_repo: forkRepo, pack_id: "team-onboarding" }]);
});

test("existing Explore conversations can still read their gallery resource and display settings", async (t) => {
  const fixture = await startFixture(t);
  for (const suffix of ["", "/catalog", "/start"]) {
    const bases = ["ui://structure/v5/explore", "ui://structure/v4/explore", "ui://structure/v3/explore", "ui://structure/v2/explore", "ui://structure/explore"];
    const [current, ...aliases] = await Promise.all(bases.map(async (base) => {
      const uri = base + suffix;
      const resource = (await fixture.request("resources/read", { uri })).contents[0];
      assert.equal(resource.uri, uri);
      return resource;
    }));
    for (const alias of aliases) {
      assert.ok(current.text && alias.text === current.text, `Gallery HTML differs for ${alias.uri}`);
      assert.equal(alias.mimeType, current.mimeType);
      assert.deepEqual(alias._meta, current._meta);
    }
    assert.equal(current._meta["openai/ui"].preferredDisplayMode, suffix === "/start" ? "inline" : undefined);
  }
});

test("the gallery keeps native Continue in place without submitting a fork", async (t) => {
  const fixture = await startFixture(t);
  const answers = { ...forkAnswerDefaults, client_name: "Custom Vet Clinic" };
  const { frame, uri, calls, messages, confirmations } = await openCard(t, fixture, "list_forkable", {}, { action: "accept", content: answers });
  assert.equal(uri, "ui://structure/v5/explore/catalog");
  const search = frame.getByRole("searchbox", { name: "Search templates and packs" });
  await search.fill("bright dental");
  await frame.getByRole("button", { name: "Use Bright Smile Dental template" }).click();
  await checkClientFields(frame, answers);
  assert.equal(await frame.getByRole("button", { name: "Open in new chat" }).count(), 0);
  assert.equal(await frame.getByRole("button", { name: "Create private repo on GitHub" }).count(), 0);
  await frame.getByRole("button", { name: "Review details", exact: true }).click();
  await frame.getByText(/Create a private GitHub repository for Custom Vet Clinic/).waitFor();
  assert.deepEqual(confirmations, []);
  assert.deepEqual(calls, [{ name: "fork", args: { base_repo: DEMO_BASE_REPO } }]);
  assert.deepEqual(messages, []);
  await frame.getByRole("button", { name: "Back to Explore" }).click();
  assert.equal(await search.inputValue(), "bright dental");
});

test("each new gallery card keeps its selected seed through review and creation", async (t) => {
  const writes = [];
  const fixture = await startFixture(t, {
    async createFork(_config, repo, answers, seed) {
      writes.push({ repo, seed, answers });
      const base = forkBases.find((entry) => entry.repo === repo);
      assert.ok(base);
      return { reused: false, receipt: {
        ...receipt, base_repo: repo, base_name: base.name, base_sha: seed, seed_sha: seed,
        client_name: answers.client_name, playbook_count: base.counts.playbook_count,
        identity_count: base.counts.identity_count, skipped_private_count: base.counts.private_count,
      } };
    },
  });
  const { frame, calls, confirmations } = await openCard(t, fixture, "explore.open", {});
  const search = frame.getByRole("searchbox", { name: "Search templates and packs" });
  const bases = forkBases.slice(1).filter((base) => base.kind === "company" && base.start === "template");
  for (const [index, base] of bases.entries()) {
    const answers = forkDefaultsForBase(base.repo);
    await search.fill(base.name);
    const button = frame.getByRole("button", { name: `Use ${base.name} template` });
    await button.click();
    await checkClientFields(frame, answers);
    await frame.getByRole("button", { name: "Review details", exact: true }).click();
    await frame.getByText(new RegExp(`${base.name}.*${base.seedSha.slice(0, 7)}`)).waitFor();
    assert.equal(writes.length, index);
    assert.equal(confirmations.length, index);
    await frame.getByRole("button", { name: "Create private repo on GitHub" }).click();
    await frame.getByRole("heading", { name: answers.client_name }).waitFor();
    assert.equal(await frame.locator("#playbook-count").textContent(), String(base.counts.playbook_count));
    assert.deepEqual(writes[index], { repo: base.repo, seed: base.seedSha, answers });
    assert.equal(confirmations[index].intent, "create-fork");
    await frame.getByRole("button", { name: "Back to Explore" }).click();
    assert.equal(await button.evaluate((element) => element.ownerDocument.activeElement === element), true);
  }
  assert.deepEqual(calls, bases.map((base) => ({ name: "fork", args: { base_repo: base.repo } })));
});

test("inspect a template without starting a fork and return to the same search", async (t) => {
  const fixture = await startFixture(t);
  const { frame, calls, confirmations } = await openCard(t, fixture, "explore.open", {});
  const search = frame.getByRole("searchbox", { name: "Search templates and packs" });
  await search.fill("bright smile");
  const view = frame.getByRole("button", { name: "View details for Bright Smile Dental", exact: true });
  await view.click();
  const details = frame.getByRole("region", { name: "Bright Smile Dental" });
  await details.getByRole("heading", { name: "Inside the template" }).waitFor();
  assert.equal(await details.locator("#template-details-revision").getAttribute("title"), forkBases[0].seedSha);
  await details.getByText("6 private records kept at source", { exact: true }).waitFor();
  await details.locator("summary", { hasText: "Weekly Client Update" }).click();
  await details.getByText("routines/weekly-client-update.md", { exact: true }).waitFor();
  assert.deepEqual(calls, []);
  assert.deepEqual(confirmations, []);

  await details.getByRole("button", { name: "Back", exact: true }).click();
  assert.equal(await search.inputValue(), "bright smile");
  assert.equal(await view.evaluate((element) => element.ownerDocument.activeElement === element), true);
  await view.click();
  await details.getByRole("button", { name: "Use Bright Smile Dental template" }).click();
  await checkClientFields(frame);
  assert.deepEqual(calls, [{ name: "fork", args: { base_repo: DEMO_BASE_REPO } }]);
  assert.deepEqual(confirmations, []);
  await frame.getByRole("button", { name: "Back to template" }).click();
  await details.getByRole("heading", { name: "Inside the template" }).waitFor();
});

test("Genesis recommends only the matching template and loads the catalog on demand", async (t) => {
  const fixture = await startFixture(t);
  const repo = "runstructure/consulting-engagement";
  const { frame, uri, calls, confirmations } = await openCard(t, fixture, "genesis.open", {
    kind: "project", template_repo: repo,
  });
  const resource = (await fixture.request("resources/read", { uri })).contents[0];
  assert.equal(resource._meta["openai/ui"].preferredDisplayMode, "inline");
  const recommendation = frame.getByRole("region", { name: "Recommended template" });
  await recommendation.getByRole("heading", { name: "Consulting Engagement" }).waitFor();
  await recommendation.getByText("9 operating files to copy", { exact: true }).waitFor();
  await recommendation.getByText("2 identity files to write", { exact: true }).waitFor();
  await recommendation.getByText("1 private record kept at source", { exact: true }).waitFor();
  assert.equal(await frame.getByRole("heading", { name: "AI Device Fleet" }).count(), 0);
  assert.equal(await frame.getByRole("searchbox").count(), 0);
  await recommendation.getByRole("button", { name: "View details for Consulting Engagement" }).click();
  const details = frame.getByRole("region", { name: "Consulting Engagement" });
  await details.getByText("engagement/brief.md", { exact: true }).waitFor();
  await details.getByRole("button", { name: "Back", exact: true }).click();
  assert.deepEqual(calls, []);

  await frame.getByRole("button", { name: "Browse templates" }).click();
  await frame.getByRole("heading", { name: "AI Device Fleet" }).waitFor();
  await frame.getByRole("heading", { name: "Bright Smile Dental" }).waitFor();
  await frame.getByRole("button", { name: "Back to recommendation" }).click();
  await recommendation.getByRole("button", { name: "Use Consulting Engagement template" }).click();
  const projectName = frame.getByRole("textbox", { name: "Project name" });
  await projectName.waitFor();
  assert.equal(await projectName.inputValue(), forkDefaultsForBase(repo).client_name);
  assert.deepEqual(calls, [{ name: "list_forkable", args: {} }, { name: "fork", args: { base_repo: repo } }]);
  assert.deepEqual(confirmations, []);
});

test("Genesis separates blank starters, project templates, and opened repositories", async (t) => {
  const writes = [];
  const fixture = await startFixture(t, {
    async createFork(_config, repo, answers, sha) {
      writes.push({ repo, answers });
      const base = forkBases.find((entry) => entry.repo === repo);
      const forkRepo = `runstructure/${answers.client_name.toLowerCase().replaceAll(" ", "-")}`;
      return { reused: false, receipt: {
        ...receipt, base_repo: repo, base_name: base.name, base_sha: sha, seed_sha: sha, client_name: answers.client_name,
        fork_repo: forkRepo, fork_url: `https://github.com/${forkRepo}`,
        playbook_count: base.counts.playbook_count, identity_count: base.counts.identity_count, skipped_private_count: base.counts.private_count,
      } };
    },
  });
  const { frame, confirmations, calls } = await openCard(t, fixture, "genesis.open", { kind: "project" });
  await frame.getByRole("heading", { name: "Start a project", exact: true }).waitFor();
  assert.equal(await frame.getByRole("heading", { name: "Company templates" }).count(), 0);
  assert.equal(await frame.getByRole("heading", { name: "Optional workflow packs" }).count(), 0);
  const starters = frame.getByRole("region", { name: "Start from scratch" });
  const templates = frame.getByRole("region", { name: "Project templates" });
  const recent = frame.getByRole("region", { name: "Repositories opened here" });
  assert.equal(await recent.count(), 0);
  await templates.getByRole("button", { name: "Use Consulting Engagement template" }).waitFor();
  await templates.getByRole("button", { name: "Use Research Sprint template" }).waitFor();
  assert.equal(await templates.getByRole("button", { name: "Start a project from scratch" }).count(), 0);
  await starters.getByRole("button", { name: "Start a project from scratch" }).click();
  const projectName = frame.getByRole("textbox", { name: "Project name" });
  await projectName.waitFor();
  assert.equal(await projectName.inputValue(), "");
  await projectName.fill("Ridge Project");
  await frame.getByRole("textbox", { name: "Project lead and working style" }).fill("Sam · Verify and document changes");
  await frame.getByRole("textbox", { name: "What outcome should this project deliver?" }).fill("A private research workspace.");
  await frame.getByRole("button", { name: "Review details", exact: true }).click();
  await frame.getByRole("heading", { name: "Review project details" }).waitFor();
  assert.deepEqual(confirmations, []);
  assert.deepEqual(writes, []);
  await frame.getByRole("button", { name: "Create private repo on GitHub", exact: true }).click();
  await frame.getByRole("heading", { name: "Ridge Project", exact: true }).waitFor();
  assert.equal(writes[0].repo, "runstructure/project-starter");
  assert.equal(await frame.locator("#private-count").textContent(), "0");
  assert.equal(await frame.locator("#private-route").isVisible(), false);
  assert.equal(await frame.getByRole("button", { name: "Check for updates" }).count(), 0);

  await frame.getByRole("button", { name: "Back to Explore" }).click();
  await recent.getByRole("button", { name: "Open Ridge Project receipt" }).click();
  await frame.getByRole("heading", { name: "Ridge Project", exact: true }).waitFor();
  assert.equal(confirmations.length, 1);
  assert.deepEqual(calls.map(({ name }) => name), ["fork"]);
  await frame.getByRole("button", { name: "Back to Explore" }).click();
  await templates.getByRole("button", { name: "Use AI Device Fleet template" }).click();
  await projectName.waitFor();
  assert.equal(await projectName.inputValue(), "Harbor AI Lab");
  await frame.getByRole("button", { name: "Review details", exact: true }).click();
  await frame.getByText(/AI Device Fleet \(seed-v1/).waitFor();
  assert.equal(writes.length, 1);
  await frame.getByRole("button", { name: "Create private repo on GitHub", exact: true }).click();
  await frame.getByRole("heading", { name: "Harbor AI Lab", exact: true }).waitFor();
  await frame.getByText("Written for this project", { exact: true }).waitFor();
  assert.equal(await frame.locator("#private-route").isVisible(), true);
  await frame.getByRole("button", { name: "Check for updates" }).waitFor();
  assert.equal(writes[1].repo, "runstructure/ai-device-fleet");
  assert.equal(confirmations.length, 2);
  await frame.getByRole("button", { name: "Back to Explore" }).click();
  await recent.getByRole("button", { name: "Open Harbor AI Lab receipt" }).waitFor();
  await recent.getByRole("button", { name: "Open Ridge Project receipt" }).waitFor();
});

test("the gallery pack waits for a valid destination and displays the install receipt", async (t) => {
  const installs = [];
  const fixture = await startFixture(t, {
    async installPack(_config, input) {
      installs.push(input);
      return {
        status: "installed", message: "Installed the GTM pack.",
        installed_files: [
          "departments/marketing/mission.md",
          "departments/marketing/content-strategy.md",
          "departments/marketing/listening-brief.md",
          "departments/marketing/processes/outbound-review.md",
        ],
        receipt: { ...receipt, playbook_count: 32, pack_ids: ["gtm-outbound"] },
      };
    },
  });
  const { frame } = await openCard(t, fixture, "list_forkable", {});
  const search = frame.getByRole("searchbox", { name: "Search templates and packs" });
  await search.fill("new hire");
  await frame.getByRole("article", { name: "Team Onboarding" }).waitFor();
  assert.equal(await frame.getByRole("article", { name: "Go-to-market" }).count(), 0);
  await search.fill("gtm");
  const gtm = frame.getByRole("article", { name: "Go-to-market" });
  await gtm.getByText("Install on a fork", { exact: true }).click();
  const destination = gtm.getByRole("textbox", { name: "Fork repository" });
  const install = gtm.getByRole("button", { name: "Install Go-to-market" });
  await destination.fill("invalid");
  await install.click();
  await frame.getByText("Enter a Structure fork as owner/repo.").waitFor();
  assert.deepEqual(installs, []);
  await destination.fill(forkRepo);
  await install.click();
  await frame.getByText("28 from template + 4 from packs = 32 operating files · 0 errors").waitFor();
  assert.deepEqual(installs, [{ fork_repo: forkRepo, pack_id: "gtm-outbound" }]);
});

test("a moved fork requires another approval using the visible revisions", async (t) => {
  const reviewed = {
    ...source, fork_repo: forkRepo, fork_sha: forkSha, up_to_date: false,
    changed_runs_files: [{
      path: routine, change: "modified", disposition: "apply",
      diff_lines: ["+ Open with the single number that moved most this week."],
    }],
  };
  const moved = { ...reviewed, fork_sha: movedForkSha };
  const writes = [];
  const releaseStale = Promise.withResolvers();
  const fixture = await startFixture(t, {
    async getUpdate() { return reviewed; },
    async applyUpdate(_config, approval) {
      writes.push(approval);
      if (writes.length === 1) {
        await releaseStale.promise;
        return { status: "stale", up_to_date: false, message: "The fork changed.", update: moved };
      }
      return {
        status: "applied", up_to_date: true, message: "The approved update was applied.",
        ledger: {
          ...source, fork_repo: forkRepo, fork_commit_sha: "d".repeat(40),
          applied_files: [routine], skipped_local_edits: [], upstream_records_added: 0, check_errors: 0,
        },
      };
    },
  });
  const { frame } = await openCard(t, fixture, "get_update", { fork_repo: forkRepo });
  try {
    await frame.getByText(baseSha, { exact: true }).waitFor();
    await frame.getByText(forkSha, { exact: true }).waitFor();
    assert.deepEqual(writes, []);
    await frame.getByRole("button", { name: "Take the update" }).click();
    await frame.getByRole("button", { name: "Applying update…" }).waitFor();
  } finally {
    releaseStale.resolve();
  }
  await frame.getByText(movedForkSha, { exact: true }).waitFor();
  assert.deepEqual(writes, [{ fork_repo: forkRepo, expected_base_sha: baseSha, expected_fork_sha: forkSha }]);
  await frame.getByRole("button", { name: "Take the update" }).click();
  await frame.getByRole("heading", { name: "Destination commit ledger" }).waitFor();
  assert.deepEqual(writes[1], { fork_repo: forkRepo, expected_base_sha: baseSha, expected_fork_sha: movedForkSha });
  await frame.getByText(/0 upstream record files added/).waitFor();
});

test("the gallery receipt opens an upstream review and ledger in the same pane", async (t) => {
  const writes = [];
  const destination = "d".repeat(40);
  const fixture = await startFixture(t, {
    async createFork() { return { receipt, reused: false }; },
    async getUpdate(_config, repo) {
      assert.equal(repo, forkRepo);
      return {
        ...source, fork_repo: repo, fork_sha: forkSha, up_to_date: false,
        changed_runs_files: [{ path: routine, change: "modified", disposition: "apply", diff_lines: ["+ Lead with one number."] }],
      };
    },
    async applyUpdate(_config, approval) {
      writes.push(approval);
      return {
        status: "applied", up_to_date: false, message: "Applied the approved update.",
        ledger: {
          ...source, fork_repo: forkRepo, fork_commit_sha: destination,
          applied_files: [routine], skipped_local_edits: [], upstream_records_added: 0, check_errors: 0,
        },
      };
    },
  });
  const { frame, calls, messages } = await openCard(t, fixture, "list_forkable", {});
  await frame.getByRole("button", { name: "Use Bright Smile Dental template" }).click();
  await frame.getByRole("button", { name: "Review details", exact: true }).click();
  await frame.getByRole("button", { name: "Create private repo on GitHub" }).click();
  const check = frame.getByRole("button", { name: "Check for updates" });
  await check.click();
  const back = frame.getByRole("button", { name: "Back to fork receipt" });
  await frame.getByRole("heading", { name: "Review upstream update" }).waitFor();
  assert.deepEqual(writes, []);
  assert.equal(await check.count(), 0);
  await back.click();
  await check.click();
  for (const sha of [baseSha, forkSha]) await frame.getByText(sha, { exact: true }).waitFor();
  await frame.getByText("+ Lead with one number.", { exact: true }).waitFor();
  assert.deepEqual(writes, []);
  await frame.getByRole("button", { name: "Take the update" }).click();
  await frame.getByRole("heading", { name: "Destination commit ledger" }).waitFor();
  assert.deepEqual(writes, [{ fork_repo: forkRepo, expected_base_sha: baseSha, expected_fork_sha: forkSha }]);
  assert.equal(await frame.locator("#destination-commit").getAttribute("href"), `https://github.com/${forkRepo}/commit/${destination}`);
  await frame.getByText(/0 upstream record files added/).waitFor();
  assert.deepEqual(calls.map(({ name }) => name), ["fork", "get_update", "get_update", "apply_update"]);
  assert.deepEqual(messages, []);
});
