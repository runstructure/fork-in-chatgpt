# Structure Fork rehearsal

## Before live Work QA

Install Chromium for local testing once with `npx playwright install chromium`.
Run `npm run check:work` before deploying. It builds the app and runs server and
browser checks, including native form dismissal, a missing presentation hint,
explicit fork confirmation, pack installation, and renewed approval when a
revision moves.

After deployment, run `npm run check:live` to verify the live tool metadata and
bundled HTML match the tested build. Give desktop QA one action and one expected
visible result for that release. Include the current release and ask for the
visible label or screenshot if Work behaves differently.

See the [company seed release handoff](COMPANY-SEEDS.md) for publishing and
deploying the additional Company Explore playbooks after rehearsal.

## Plugin ZIP

From the repository root, run `python3 scripts/build-plugin.py`. Import
`dist/structure-fork.zip` as a private plugin in ChatGPT. Its development
connection is Streamable HTTP at `https://mcp.runstructure.com/mcp` with
authentication set to **None**.

1. In desktop Work, open **⋯ → Company Explore**. If the launcher is missing,
   open the installed plugin and choose **Manage → Refresh tools**, then reopen
   the sidebar menu.
2. Select **Use template** on Bright Smile Dental. If Work shows its native form,
   choose **Continue** to bring the details into the card. Check the three
   fields and select **Review details**. Verify the `runstructure` demo
   organization and private visibility. Leave **Create private repo on GitHub**
   pending for a read-only install check.
3. To verify the starter prompt, choose **Try now** and send “Show me the
   company templates I can fork.” Bright Smile Dental is forkable and shows
   28 operating files, 5 identity files, and 6 private records. Sundial, Alder
   Advisory, and Tideglass Hospitality also have pinned seeds. **Search templates
   and packs** identifies the
   current gallery. Use the starter prompt in a fresh Work chat if the desktop
   sidebar has kept an earlier gallery open.
4. Search for **Go-to-market**, **Referral Partners**, or **Team Onboarding** to find
   the corresponding pack. Choose **Install on a fork**, enter the destination
   repository, and select that pack’s install button when ready. On the fork
   receipt, **Optional workflow packs** shows what's installed and **Open repository on
   GitHub** opens the destination repository.

## Try the Consulting Engagement workflows

These prompts use the bundled fictional Fernport workspace. The results cite
workspace-relative paths from the sample and require no GitHub access.

- “Use `draft_engagement_kickoff` to draft the Fernport kickoff.” Show the scope,
  decision owner, working cadence, and questions to confirm at kickoff.
- “Use `review_engagement_deliverable` to review Fernport’s first recommendation
  draft.” Show the missing early signal and the acceptance criterion it comes from.
- “Run the Fernport deliverable review on the revised draft.” Show the measurable
  early signal and the result **ready for human review**.

## One-minute recording

Use the existing **Structure Demo QA** connection in ChatGPT Work. Open
**Company Explore** from the sidebar or select **@Structure Demo QA** and send
“Show me the company and project templates I can start with.” Keep the gallery,
creation, and update clips in that order and trim loading time between actions.

Use **Bright Smile Dental → Use template** with these fictional details:

- **New client name** · Juniper Vet
- **Owner and voice** · Dr. Avery Chen · Calm, direct, kind
- **What does the company do?** · A small animal clinic serving families in Tacoma.

Bright Smile’s `main` already has the rehearsal update. A fresh fork starts at
`seed-v1`, so **Check for updates** immediately has the weekly routine change to
review. Follow the repo name in the receipt if Structure adds a suffix. On a
second take after approving the update, use a new fictional clinic name for a
fresh fork. If approval latency is too long, end on the live diff and both pinned
revisions and skip the sentence about the applied result.

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:09 | Open Company Explore inside Work. | Structure makes the way a company works forkable. Agents get a Git workspace with the roles, routines, and instructions they need. |
| 0:09–0:17 | Show company and project templates, then select Bright Smile Dental. | In ChatGPT, I can discover a company to fork or start a project from a template, like a consulting engagement. |
| 0:17–0:29 | Show Juniper Vet’s details, the private `runstructure` destination, and **Create private repo on GitHub**. | I’m using Bright Smile’s setup for a new client, Juniper Vet. I review the details and create a private GitHub repo right here. |
| 0:29–0:41 | Hold on the `28 / 5 / 6` receipt and the real branch and commit. Show `AGENTS.md` under the repository’s starting files. | Twenty-eight operating files came over, five identity files were written for Juniper, and six private records stayed behind. Here’s the first Git commit. |
| 0:41–0:54 | Click **Check for updates**, hold on the change and both revisions, then click **Take the update** and show the ledger. | When Bright Smile improves a routine, I can review what Juniper would receive. I approve one change. The ledger confirms zero private records were added. |
| 0:54–1:00 | Hold on the destination commit. | We built the ChatGPT flow with Codex today, using Structure’s existing compiler. |

Use the on-demand update for this take. Check playback for a 60-second runtime,
readable repo and commit, and a visible approval before the ledger.

## One-tap mixed commit

1. Set a rehearsal-only `DEMO_TRIGGER_TOKEN` on the deployment that serves
   `https://mcp.runstructure.com`. Leave it unset outside rehearsal. The
   server's GitHub token needs Contents write access to
   `runstructure/bright-smile-dental`.
2. On iPhone, create a shortcut named **Push Structure Demo**. Add a **URL**
   action for `https://mcp.runstructure.com/demo/trigger`, followed by **Get
   Contents of URL** set to **POST**.
3. Add the header `Authorization` with value `Bearer <DEMO_TRIGGER_TOKEN>`.
   Set **Request Body** to **JSON** and add the text field `base_repo` with
   value `runstructure/bright-smile-dental`. Keep the shortcut private.
4. Add **Show Result** for the response and put the shortcut on your Home
   Screen. Tap it once at the mixed-commit beat. The response shows
   `pushed` or `already_pushed` and the commit URL. Both statuses identify
   the same push until the next reset.

## Review an update on demand

After the demo push, ask Structure in the Maple Vet Work chat to review the
upstream changes for `runstructure/maple-vet`. The review uses
`get_update` and shows the shareable diff, the count of excluded records, and
both pinned commits. Review the card before clicking **Take the update**.
Use the resulting ledger to verify the destination commit and zero upstream
record files added. Describe this flow as an on-demand review.

## Verify a live Dot subscription

After the final deploy, open **Structure Demo QA** in Work and confirm its
**Events** section lists `base.updated`. Select **Work → Cloud** and use the
Dot or conversation that should receive the update. Select **@Structure Demo
QA** and send:

> Subscribe to Structure’s `base.updated` event for base
> `runstructure/bright-smile-dental` and fork `runstructure/oak-ridge-physio`.
> When it arrives, show the proposed changes and wait for my approval before applying them.

Check `/health` for a `base.updated` registration for `runstructure/oak-ridge-physio`
before triggering the next mixed push. Confirm the signed delivery and that the
Dot or conversation opens the update. The demo uses dyno-local storage, so rearm
after a deploy or restart. Use the on-demand review if the Work host cannot
register the event. [OpenAI MCP Events test steps](https://developers.openai.com/plugins/build/mcp-events#test-in-chatgpt)

## Reset between takes

Wait for any pending update to finish and pause phone taps until the reset
completes. Provide `GITHUB_TOKEN` through your shell's environment with read
and force-push access to the two fixture branches and permission to delete the
exact rehearsal fork. Use a credential that can see private forks in the
demo org. For apply mode, also provide the deployed `DEMO_TRIGGER_TOKEN` through
the environment.

```sh
node --experimental-strip-types scripts/demo-reset.mjs
node --experimental-strip-types scripts/demo-reset.mjs --apply
```

The first command checks the GitHub refs and fork manifest. Apply mode purges
only the `runstructure/maple-vet` subscription on the authenticated endpoint,
restores Bright Smile `main` to `seed-v1` and Oak Ridge `main` to `4b30e90`
using force-with-lease, then removes the verified `runstructure/maple-vet` repo
if present. Confirm in `https://mcp.runstructure.com/health` that the Oak Ridge
subscription is still active and Maple Vet is clear. Re-run the dry run after
a failure to see the current state.
