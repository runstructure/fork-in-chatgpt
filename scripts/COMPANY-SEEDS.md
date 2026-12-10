# Company Explore seed release

Company Explore uses private fixture repositories alongside Bright Smile Dental. Each contains synthetic data. Genesis shows a blank company or project scaffold alongside the templates for that kind. The Maple Vet rehearsal uses its existing repository and reset procedure.

## Pinned seeds and measured counts

Each seed uses a lightweight `refs/tags/seed-v1` tag at the listed commit. Counts come from the fork engine against the exact seed trees. Identity is the five resettable files under `company/`. Sundial's exclusions are three records, a routine marked private, and a draft routine that points to a restricted record. Alder Advisory and Tideglass each have three synthetic record exclusions.

| Private repository | Seed commit | Operating files | Identity files | Excluded files |
| --- | --- | ---: | ---: | ---: |
| `runstructure/sundial` | `2faf5e0ccab748fce694bdd6f95055b9f8e7fd8f` | 38 | 5 | 5 |
| `runstructure/alder-advisory` | `76323e06d0d989d89dcef305f011652ecbe066f7` | 31 | 5 | 3 |
| `runstructure/tideglass-hospitality` | `bceaad1a8fff30d193c06096733d5002ee8470a8` | 31 | 5 | 3 |
| `runstructure/ai-device-fleet` | `c1a7f8542618ce4a32e77c006b917ec4338fbdb8` | 8 | 2 | 1 |
| `runstructure/consulting-engagement` | `d9078c78493114e5be5e1ae7c15ad895dccd59c0` | 9 | 2 | 1 |
| `runstructure/research-sprint` | `0035d32f8fbf132361b0ad5f8f1cbc0ef19766ee` | 7 | 2 | 1 |
| `runstructure/company-starter` | `be2d8c7b03551656d967eca1d708b8740a054753` | 1 | 5 | 0 |
| `runstructure/project-starter` | `9696994dc80a1695cb0f44ab262b3fd5188c407d` | 2 | 2 | 0 |

The fixture command builds standalone Git roots from the tracked sources in [fixtures/companies](../fixtures/companies) using fixed commit metadata. Structure generates the agent dialects and hooks during verification and in each private destination. The app fetches the exact catalog SHA even after the base's `main` advances. The manifest records the initial pin in `seed_commit` and the last applied upstream revision in `base_commit`. The destination's signed repository description binds the new fork to the selected base and seed.

## Verify and publish initial refs

From the app repository with Node, Chromium and the Structure CLI installed, run:

```sh
npm ci
npm run check:seeds
npm run check:work
seed_root=$(mktemp -d)
npm run prepare:seeds -- "$seed_root"
```

`check:seeds` uses temporary bare Git remotes and a local GitHub API fixture. With Structure CLI build `2026-12-01`, each seed passed `structure compile --write` and `structure check --json` with zero errors, warnings, or informational findings. The resulting forks passed the same check with one root commit, rewritten identity, discoverable schedules and zero private fixture paths or markers. It also verifies pack installation and a filtered upstream update with both revisions pinned. `check:work` checks the app and browser flow from each gallery button through explicit creation.

Compare the output of `prepare:seeds` with the table. For first publication, create a private empty repository under `runstructure` and publish `main` and the tag directly from the prepared seed directory:

```sh
for slug in sundial alder-advisory tideglass-hospitality ai-device-fleet company-starter project-starter consulting-engagement research-sprint; do
  gh repo create "runstructure/$slug" --private || break
  git -C "$seed_root/$slug" push "https://github.com/runstructure/$slug.git" refs/heads/main refs/tags/seed-v1 || break
  git ls-remote "https://github.com/runstructure/$slug.git" refs/heads/main refs/tags/seed-v1 || break
done
```

If any name already exists, inspect the repository and its refs with the org maintainer before publishing that seed. Both remote refs should resolve to the SHA in the table on initial publication. Confirm the hosted MCP GitHub credential can read the new repos and that it retains permission to create and write private destination repos. Point a GitHub push webhook for the new repos at `https://mcp.runstructure.com/webhooks/github` with the deployment's signing secret if enabling `base.updated` notifications. On-demand update review uses GitHub directly.

## Deploy

1. After verifying the refs and hosted credential, build and test the integrated source revision. Fetch `heroku-mcp/main`, create a deploy commit from the tested source tree with the current Heroku tip and source commit as parents, then push that commit to `heroku-mcp/main`.
2. Run `npm run check:live` from the tested build. It verifies the hosted health response, MCP tool bindings, and bundled card contents.
3. Refresh the Structure plugin tools in Work and open a fresh Company Explore. Verify that Sundial, Alder Advisory, and Tideglass Hospitality each show **Use template** with the counts above. Open a new base and verify the displayed seed, three client fields, **Review details**, and the separate **Create fork** action. Verify that Bright Smile still opens with the Maple Vet defaults. Build the private plugin ZIP with `python3 scripts/build-plugin.py`.
4. In Work, select **@Structure** and send “Use Structure to start a consulting project.” Genesis should show **Start from scratch** separately from **Project templates**, including AI Device Fleet, Consulting Engagement, and Research Sprint. You can also open **Company Explore** and choose **Consulting Engagement** directly. The project overview and working agreements are rewritten, the decision log starts fresh, and private records are excluded. After creating a project, **Repositories opened here** can reopen its receipt in the same Explore view.
