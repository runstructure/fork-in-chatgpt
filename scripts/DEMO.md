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

| Time | Show |
| --- | --- |
| 0:00–0:10 | Open Company Explore and point to Bright Smile Dental’s three file counts. Explain how a company template carries its operating files into a fork while leaving private records behind. |
| 0:10–0:25 | Select **Review details** for Maple Vet, show the GitHub destination, and click **Create private repo on GitHub**. Hold on the repository, branch, commit, and the three counts. |
| 0:25–0:48 | After the rehearsal push, ask Structure to show the Maple Vet upstream diff. Show the weekly routine change, the excluded-record count, and both revisions before approving. |
| 0:48–1:00 | Show the destination ledger with one routine applied and zero upstream record files added. Credit Codex for building and testing the fork card. |

The Structure compiler, hosted MCP baseline tagged `pre-hackathon`, generic
event plumbing, and synthetic fixtures predate the build window. We built the
typed fork and update engine, ChatGPT app surfaces, optional workflow packs, and filtered
upstream event integration during the hackathon. Describe the recorded upstream
sync as on-demand.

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
