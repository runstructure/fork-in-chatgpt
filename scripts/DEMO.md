# Structure Fork rehearsal

## Plugin ZIP

From the repository root, run `python3 scripts/build-plugin.py`. Import
`dist/structure-fork.zip` as a private plugin in ChatGPT. Its development
connection is Streamable HTTP at `https://mcp.runstructure.com/mcp` with
authentication set to **None**. Open **Company Explore** from the sidebar, or
choose **Try now** on the plugin page and send “Show me the company playbooks I
can fork.” Both open the gallery with the **Fork** action on Bright Smile Dental.
Select **Fork** to review the prefilled client details in the gallery. Select
**Create fork** to create the company and show its receipt. **Open in new chat**
is available in clients that support the handoff.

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
upstream playbook changes for `runstructure/maple-vet`. The review uses
`get_update` and shows the shareable diff, the count of excluded records, and
both pinned commits. Review the card before clicking **Take the update**.
Use the resulting ledger to verify the destination commit and zero upstream
record files added. Describe this flow as an on-demand review.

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
