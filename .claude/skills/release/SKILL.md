---
name: release
description: Guide a maintainer through an Element Call release (release candidate, final or hotfix), explaining each step and asking for every choice. With `status`, report whether branch, tracker ticket, release and deployments are in sync.
argument-hint: "[version, e.g. v0.31.0-rc.1] | status [version or tracker issue]"
disable-model-invocation: true
---

Arguments (may be empty): $ARGUMENTS

You are walking a maintainer through a release. They decide and click, you
explain, check and prepare.

Which of the two modes runs is decided first, before any command:

- Arguments start with `status` → [Status mode](#status-mode).
- Arguments name a version → the [Steps](#steps) for that version.
- No arguments → ask, as the very first thing and in these words: "Status check or
  new release?" with the options **Status check** (report whether branch, tracker,
  release and deployments of a release in flight are in sync, and help fix what is
  not) and **New release** (walk through cutting the next RC, final or hotfix).
  Run nothing before the answer.

## Access: read-only on purpose

The recommended setup is a fine-grained `gh` token with resource owner
`element-hq` and read-only permissions (Contents, Issues, Pull requests, Actions)
on `element-call` and `voip-internal`. A token owned by a personal account cannot
see `voip-internal`, whatever its permissions.

A release is then never fully automated: every write on GitHub — saving and
publishing the release, starting a deployment, editing the tracker or a release
description, labelling or opening a PR — is a click or a paste the maintainer
makes in the web UI, with text you prepared. Do not ask for a token with write
access and do not suggest switching to one. If the token happens to have it,
still hand those writes to the user unless they tell you in this session to do
them yourself.

Git is the one exception, because `git push` goes through the maintainer's own
SSH key and not through the token. You may propose to create and push a release
branch or a tag from here. Each push is its own `AskUserQuestion` naming the ref
and the commit (sha and subject) it will point at, with "I do it in the web UI"
as the other option, and you run it only on a yes:

```sh
git push origin <sha>:refs/heads/release-vX.Y.Z   # new branch, no checkout needed
git tag <tag> <sha> && git push origin <tag>      # new tag
```

Only refs that do not exist on the remote yet. Never force, never move or delete
a ref, never push to `main`. A pushed tag triggers nothing by itself — the
publish workflows start when the GitHub release for it is published — but it
fixes the commit of that release, so treat a tag push like the publish question.

What a read-only token cannot do, so you do not waste calls on it:

- Generate release notes, see draft releases, create or edit a release, re-run a
  workflow, change a PR label, edit an issue.
- See repositories it was not given, such as the runs of
  `element-hq/element-call-webapp-deployments`. Without `voip-internal` on the
  token the tracker issue is out of reach too: fall back to the user pasting it.

Hand-over therefore goes through the clipboard and the chat:

- To the user, always in this order:
  1. Write the text to a scratch file and show it.
  2. Give the link of the page where that text lives — the deepest link there is,
     see [Links](#links) — and say where on that page it goes and what it
     replaces. No clipboard action without its link, also on a repeat.
  3. Tell the user to open the link first and then answer yes, and ask with
     `AskUserQuestion`: "Copy to clipboard?" — Yes / No.
  4. On yes, copy it with `pbcopy < file` (macOS; `wl-copy` or
     `xclip -selection clipboard` on Linux) and confirm that it is in the
     clipboard, ready to paste. On no, leave the clipboard alone; the text stays
     on screen and in the scratch file.

  Never copy without that yes: it overwrites whatever the user had copied.

- From the user: they paste into the chat, or copy and tell you, and you read it
  with `pbpaste` (`wl-paste`, `xclip -o`). Ask before reading the clipboard.
- Give pre-filled links where GitHub supports them, so the user checks fields
  instead of typing them.

## Links

Every time you name something the user can open, give its link: a release, a tag,
a branch, a commit, a PR, an issue, a workflow run, a deployed site, a package
page. Every action the user takes in the browser starts from a link that lands as
close to the action as GitHub allows, with as much filled in as it allows. Write
the link out in full with the values of this release in it — never a pattern with
placeholders, never "go to the releases page".

Where the text of a clipboard action lives:

| Text                         | Link                                                                                                                                    | Then                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Tracker body, existing issue | `https://github.com/element-hq/voip-internal/issues/<n>`                                                                                | "…" on the first comment → Edit → replace all |
| Tracker body, new issue      | `https://github.com/element-hq/voip-internal/issues/new?template=release-element-call.md&title=Element+Call+X.Y.Z+release`              | check the title, submit                       |
| New draft release            | `https://github.com/element-hq/element-call/releases/new?tag=<tag>&target=release-vX.Y.Z&title=<tag>&prerelease=1`                      | step 9                                        |
| Published release            | `https://github.com/element-hq/element-call/releases/edit/<tag>`                                                                        | replace the description, "Update release"     |
| Draft release                | the draft's own edit link, which only the user can see: ask for it once and reuse it                                                    | paste at the place you name                   |
| Backport PR                  | `https://github.com/element-hq/element-call/compare/release-vX.Y.Z...<branch>?quick_pull=1&title=<url-encoded title>&labels=<PR-label>` | paste the body, create                        |
| PR label fix                 | `https://github.com/element-hq/element-call/pull/<n>`                                                                                   | "Labels" in the sidebar                       |
| New release branch (web UI)  | `https://github.com/element-hq/element-call/branches`                                                                                   | "New branch", source the tag or commit        |
| Re-run of a publish job      | the run's `url` from `gh run list --json url`                                                                                           | "Re-run failed jobs"                          |

A short text may also go into the link itself (`&body=<url-encoded text>` on the
new-issue, new-release and `quick_pull` forms) when the whole link stays under
about 6000 characters; then say so and skip the clipboard question. Longer text
goes through the clipboard.

Deployments. The link is the deploy workflow's own page, taken from the tracker
item for that environment, not the repository's Actions overview. GitHub cannot
pre-fill the "Run workflow" form from a link, so make up for it in the message:
directly under the link list every field of the form in the order the tracker
names them, each with the exact value to select or type (environment, tag), so
that nothing has to be looked up. Add the links needed after the click: the
workflow's run list to watch the run, the deployed site, and each smoke-test URL
the tracker gives with its values filled in. If the tracker's link or field names
have changed, use the tracker's.

## How to run this

- One step at a time, in order. Before each step say in two or three sentences
  what it does and why, then show what you found.
- Every choice goes to the user through `AskUserQuestion`: put your recommendation
  first and say what each option leads to. Never pick a default silently, even
  when the answer looks obvious.
- Read-only commands (`git fetch`, `gh … view/list`, `npm view`, `curl` on a
  public registry) run without asking.
- When the user has to do something in the browser, give numbered instructions
  with the exact values, then wait for them to say it is done. Afterwards verify
  what you can from outside (a tag, a branch, a workflow run) and ask them to
  confirm what you cannot see.
- Never move or delete a tag or a published release. If a published release is
  wrong, the fix is a new version; say so and stop.
- Scratch files go in `agent-workspace/release-<version>/`: `notes.md` for the
  release notes, `tracker.md` for the tracker issue body, `description.md` for a
  corrected release description.
- If a step fails, show the output and ask how to continue. Do not skip ahead.

## What a release is here

Publishing a GitHub release is the whole trigger. There is no version bump commit:
`package.json` stays at `0.0.0` and the tag name is the version. Publishing starts
three workflows, each of which also appends its own section to the release notes:

| Workflow                         | Publishes                                                                                                                                    |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `publish.yaml`                   | Full package: tarball + sha256 on the release, Docker image `ghcr.io/element-hq/element-call:<tag>` and `:latest` (also for an RC)           |
| `publish-embedded-packages.yaml` | Embedded tarball + sha256, npm `@element-hq/element-call-embedded`, Android AAR on Maven Central (final only), a tag on `element-call-swift` |
| `publish-component.yaml`         | npm `@element-hq/element-call-component`                                                                                                     |

The tag shape decides the npm dist-tag: `vX.Y.Z` → `latest`, `vX.Y.Z-rc.N` → `rc`,
anything else → `other`. npm versions, Maven Central artifacts and the Swift tag
cannot be taken back once published.

Branching: a branch `release-vX.Y.Z` is cut from `main` for the first RC and every
tag of that version is the tip of that branch. Fixes found during the RC phase
land on `main` first and reach the branch as PRs titled `[backport] …`, each with
its one `PR-*` label. A hotfix gets its own `release-vX.Y.Z` cut from the previous
final's tag. The final is normally the very commit of the last RC.

## The release tracker

The team's process lives in the tracker template in the private
`element-hq/voip-internal` repo: `.github/ISSUE_TEMPLATE/release-element-call.md`.
One tracker issue per version follows it from the first RC through deployments to
the announcement. The template is the source of truth: it changes, and it lists
steps this skill only points at (deployments, smoke tests, announcements). Where
it disagrees with this skill, follow the template and tell the user about the
difference so the skill can be fixed. Its contents are internal — never copy them
into this repository.

## Status mode

`/release status [version or tracker issue]` answers one question: is everything
in sync? It checks four things — the branch, the tracker ticket, the release and
the deployments — reports, and then offers help with each thing that is out of
sync. The checks change nothing; every fix is proposed and waits for a yes.

**Which release.** Take the version (`0.31.0`, `v0.31.0-rc.1`) or the tracker
issue (number or link) from the arguments. If neither was given, ask: list the
open trackers
(`gh issue list -R element-hq/voip-internal --state open --search "Element Call release in:title"`)
and the newest version among the tags as options. From a tracker take the version
from its title; from a version find the tracker by title. If the token cannot
read `voip-internal`, ask the user to paste the tracker body. Nothing else is
asked before the report.

Fetch first (`git fetch origin --tags --prune`), then check:

**Branch** — `release-vX.Y.Z`

- It exists (`git ls-remote --heads origin release-vX.Y.Z`).
- Every tag of the version (`git tag --list 'vX.Y.Z*'`) is on it, and the newest
  tag is its tip; list commits on the branch after that tag as "not yet released".
- Commits on the branch that are not on `main`
  (`git cherry -v origin/main origin/release-vX.Y.Z`): each should be a backport
  whose fix is on `main` under another sha; name the ones with no counterpart.
- CI state of the tip (step 8's commands).
- Open PRs against the branch (`gh pr list --base release-vX.Y.Z`).

**Ticket** — the tracker issue

- Each item of the tracker, ticked or not, against what can be seen from outside:
  the branch, each tag, each published release and its pre-release flag, the
  publish workflow runs, each deployment (below). Report both directions: ticked
  but not true, and true but not ticked.
- One "Release Candidate N" section per RC tag that exists, with the tag name
  filled in rather than the placeholder.
- "Issues & backports": every merged `[backport]` PR on the branch is listed, and
  every listed link resolves to a merged PR.
- Items the current template has that the issue lacks (read the template as in
  step 2).
- Open release blockers, from the search the template links to.

**Release** — every tag of the version, newest first

- Tag, published GitHub release, pre-release and latest flags as the tag shape
  demands; `gh release list` still marks the right release as Latest.
- The three publish workflow runs for the tag and their jobs (step 12).
- Assets, npm versions and dist-tags, Docker image, Swift tag, and Maven Central
  for a final (step 13).
- The description, section by section: the generated changelog with a "Full
  Changelog" link comparing the right two tags; each of the three appended
  sections exactly once, with install lines naming this version; hand-written
  parts kept in `agent-workspace/release-<version>/notes.md`, if that file
  exists, still present; the title equal to the tag. A missing, duplicated or
  stale section is a mismatch.

**Deployments** — each environment the tracker names

The deployed version is baked into the main bundle. Read it from outside:

```sh
js=$(curl -sL https://<host>/ | grep -oE '/assets/index-[A-Za-z0-9_-]+\.js' | head -1)
curl -s "https://<host>$js" | grep -oE 'Element Call v[0-9]+\.[0-9]+\.[0-9]+(-rc\.[0-9]+)?'
```

- Compare with what the tracker expects: the RC environment on the newest RC, the
  production environment on the final once the "Release" section is reached, and
  whatever lag the tracker states for the others (some are deliberately kept a
  version behind).
- If the token can read the deployments repository, also show the last deploy run
  per environment; if not, say so.
- Hosts that are not reachable from this machine (VPN-only ones) are "not
  checkable", not "out of sync".

**Report.** Open with one line for the whole release, e.g. "24/31 in sync". Then
one table per area with the columns item, expected, found, verdict (in sync / out
of sync / not checkable). Directly above each table put its own count in the form
`3/10 (in sync)` — rows in sync over all rows of that table, "not checkable" rows
counted in the total — so the state of an area can be read without the table.
After the tables, a list "To bring in sync", ordered by what blocks the next
tracker item, each entry naming who does what where.

**Follow-up.** After the report, go through the out-of-sync items in that order
and propose the fix for each, one `AskUserQuestion` per fix, always with "Skip"
as an option. A skipped item stays in the list. What to propose:

- **Missing release branch.** Propose to create and push it (the git exception
  under Access): from the version's newest tag when one exists, from the commit
  the user names otherwise. If a local `release-vX.Y.Z` exists, say where it
  points and whether that matches; push that one only when it does.
- **Missing tag.** Only when the tracker item for it is the next open one and no
  GitHub release exists for it: propose to create and push the tag on the release
  branch tip. A tag that exists on the wrong commit is never fixed; report it and
  stop on that item.
- **Tracker out of sync.** Build the corrected body in
  `agent-workspace/release-<version>/tracker.md` from the issue as it is now:
  tick what is verifiably done, fill in placeholders (tag names, backport links,
  a duplicated "Release Candidate N" section), add items the template has
  gained. Untick an item that is ticked but not true only if the user says so in
  the question; otherwise leave it and name it. Show the diff against the
  current body, then hand it over with the copy flow, link
  `https://github.com/element-hq/voip-internal/issues/<n>` ("Edit" on the first
  comment, replace everything).
- **Release description mismatch.** Build the corrected description in
  `agent-workspace/release-<version>/description.md` from the published one:
  restore a missing hand-written part, drop a duplicated section, fix a stale
  install line. Change nothing else, and do not write a workflow's section by
  hand when its job can be re-run instead — say which it is. Show the diff, then
  hand it over with the copy flow, link
  `https://github.com/element-hq/element-call/releases/edit/<tag>`.
- **Failed or cancelled publish job.** Give the run link and the "Re-run failed
  jobs" instruction (step 12).
- **Deployment behind.** Give the deploy workflow link and the filled-in form
  values as described under Links, then the tracker's remaining instructions for
  that environment. Once the user says the workflow is started, poll the deployed
  version every 30 seconds for up to ten minutes and report when it switches.
  Smoke tests are the user's: ask for their result before ticking the item.
- **Wrong flags, missing artifact, anything published wrongly.** No fix is
  proposed. Say what a correction would take (usually a new version) and leave
  the decision to the user.

When the fixes are through, run the checks again and show the report once more,
so the new counts stand next to the old ones.

## Steps

### 1. Preflight

Explain: checking tooling and the current release state.

```sh
gh auth status
git fetch origin --tags --prune
gh release list -L 10
git branch -r --list 'origin/release-v*' --sort=-committerdate | head -5
```

Summarise: the latest final, any RC series in flight, existing release branches.
Drafts are invisible to a read-only token, so ask the user whether a draft release
is already sitting on the releases page.

### 2. Tracker template and issue

Explain: fetching the current process template, and finding or starting the
tracker issue that this release ticks off.

Ask for the path of the local `voip-internal` clone (suggest a sibling of this
repo, `../voip-internal`, if it exists). Read the template from the remote branch
so the user's working tree is not touched:

```sh
git -C <clone> fetch origin
git -C <clone> show origin/main:.github/ISSUE_TEMPLATE/release-element-call.md
```

If the path moved, find it with
`git -C <clone> ls-tree -r --name-only origin/main | grep -i release`. Without a
clone, ask the user to paste the template.

Read it in full and tell the user where it differs from the steps below. Then ask:

- **New tracker** (first RC, hotfix): the user opens
  `https://github.com/element-hq/voip-internal/issues/new?template=release-element-call.md`,
  sets the version in the title and submits. Keep the template body as
  `tracker.md`.
- **Existing tracker** (next RC, final): the user gives the issue link. Read it
  with `gh issue view <n> -R element-hq/voip-internal --json body --jq .body`, or
  have the user paste the body when the token cannot; save it as `tracker.md`.
  Check every ticked item that can be checked from outside (a branch or tag that
  should exist) and report any that does not hold. If the template has gained items since the
  issue was created, list them and ask whether to add them.

From here on, after each step that completes a tracker item, tick it in
`tracker.md` and fill in what the template leaves open (tag names, issue and
backport links, a duplicated "Release Candidate N" section). At the natural
pauses — after publishing, after verification, at the end — show the diff and
hand `tracker.md` over as described under Access, with the tracker issue's link,
to be pasted over the issue body. Read the issue again just before each
hand-over, so that edits someone made in the meantime are not pasted over.

### 3. Kind of release

Ask which one this is:

- **First RC of a new version** — a new release branch from `main`.
- **Next RC** of a series in flight — picks up backports.
- **Final** — promotes the last RC.
- **Hotfix** — a patch on top of an already released final.

### 4. Version

Propose the version that follows from step 1 and the kind. For a new version, list
what merged since the last final by label (`gh pr list --state merged --base main
--json number,title,labels,mergeCommit`, keep the ones whose merge commit is not
an ancestor of the last tag) and ask minor or patch bump; features or breaking
changes argue for minor. If `$ARGUMENTS` named a version, check it against that.
Ask the user to confirm the exact tag. It must match
`^v\d+\.\d+\.\d+(-rc\.\d+)?$` and must not exist yet
(`git ls-remote --tags origin <tag>`); explain the `other` dist-tag if the user
wants a different shape.

### 5. Release branch and source commit

Explain which commit would be tagged and ask the user to choose:

- First RC: `origin/main` HEAD, or an earlier commit on `main` they name. Mention
  approved PRs that are about to merge and would miss the RC.
- Next RC: the head of `release-vX.Y.Z`.
- Final: the last RC's commit (recommended), or the release branch head if it has
  moved — then point out that those extra commits never had an RC.
- Hotfix: a new `release-vX.Y.Z` from the previous final's tag.

Show `git log --oneline <previous-tag>..<commit>` so the user sees what ships.

When the branch does not exist yet, ask how to create it: you push it from here
(the git exception under Access), or the user does it on
`https://github.com/element-hq/element-call/branches` → "New branch", name
`release-vX.Y.Z`, source the chosen commit or tag. Either way verify with
`git ls-remote --heads origin release-vX.Y.Z` that it points at the chosen commit.

### 6. Backports (next RC, final, hotfix)

For a final, first show the open release blockers the template links to, as far
as this token can see them, and ask the user to confirm none are left in the
private repo.

Ask whether anything still has to land on the release branch. For each item, ask
how: cherry-pick of a `main` PR, or a fix written for the branch. Prepare it
locally on `<handle>/backport-<topic>` and run the gates from `AGENTS.md`. The
user pushes the branch and opens the PR against the release branch; give them the
`[backport] …` title and the `PR-*` label, and hand the body over with the
compare link that opens the PR form. Merging is
theirs; wait for it, then repeat step 5's log. Record issue, `main` fix and
backport links in the tracker's "Issues & backports" list.

### 7. matrix-js-sdk pin

```sh
git show <commit>:package.json | grep '"matrix-js-sdk"'
npm view matrix-js-sdk dist-tags
```

Tell the user whether this is a tagged js-sdk release or a `github:…#<sha>` pin,
and whether something newer exists; both kinds have shipped. Ask: release with
this pin, or bump first (a PR like any other, then back to step 5).

### 8. CI on the commit

```sh
gh run list --commit <full-sha> --json name,event,status,conclusion,url
gh api repos/element-hq/element-call/commits/<full-sha>/check-runs --paginate \
  --jq '.check_runs[]|[.name,.status,.conclusion]|@tsv'
```

Use the full sha; an abbreviated one returns nothing. Explain: on `main` every
push runs the tests and dry-runs the embedded and component packaging, so a green
commit means packaging works. Lint runs on PRs only. A release-branch merge commit
has no push run; look at the checks of the PR that produced it instead
(`gh pr checks <n>`). Report anything red, running or missing and ask: go on,
wait, or stop.

### 9. Draft release with generated notes

Explain: GitHub generates the changelog from PR labels using
`.github/release.yml`; `PR-Task` PRs are left out, unlabelled ones land in
"Others". A draft is private, creates no tag and triggers nothing, so it is the
place for a last look.

Ask first, since all three are fields on the same form:

- What the notes compare against: the previous RC (recommended for a later RC) or
  the previous final (recommended for a first RC, a final and a hotfix, so the
  whole cycle shows).
- Pre-release: yes for an RC (recommended), no for a final or hotfix.
- "Latest": yes for a final or hotfix on the newest line; no for an RC or a hotfix
  on an older line.

Then the user creates the draft:

1. Open
   `https://github.com/element-hq/element-call/releases/new?tag=<tag>&target=release-vX.Y.Z&title=<tag>&prerelease=1`
   (drop `prerelease=1` for a final).
2. Check tag ("create new tag on publish"), target (the release branch, whose tip
   must still be the chosen commit), title, and set "Previous tag" by hand —
   GitHub's default is often not the one chosen.
3. Click "Generate release notes", set the two checkboxes, click **Save draft**.
4. Paste the generated notes back.

Save the paste as `notes.md`. Its first line names the commit the notes were
generated at; check it against the chosen one.

### 10. Review the notes

Show a count per category, then ask in turn:

- Entries under "Others" or in the wrong category: the user fixes the PR's label
  and regenerates, or leaves it.
- Changes hosts must react to, whatever their label: new or removed widget
  capabilities, URL parameters, config keys, component props. Read the PR
  descriptions of anything that smells like one. Offer a hand-written upgrade note
  above the list, a relabel to `PR-Breaking-Change`, both, or neither.
- Security fixes, a dependency bump worth calling out, or a summary paragraph on
  top (v0.30.1 and v0.30.2 are examples). The user dictates or approves the
  wording; do not invent advisory ids, and do not name affected hosts you have not
  checked.

Put approved text into `notes.md` and hand the block over with the link to the
draft's edit page (ask the user for it; the token cannot see drafts), saying
where in the description it goes. Do not add Docker, embedded or component
sections — the workflows append them.

### 11. Publish

This is the point of no return. Before asking, restate in one table: tag, commit
(sha and subject), pre-release and latest flags, and exactly what gets published
for this tag shape — including that Docker `:latest` moves even for an RC and
that a final spends Maven Central quota.

Ask for an explicit yes, with "keep as draft" and "delete the draft" as the other
options. On yes the user clicks **Publish release** on the draft. Then confirm
from outside:

```sh
git ls-remote --tags origin <tag>
gh release view <tag> --json tagName,isDraft,isPrerelease,targetCommitish,publishedAt
```

The tag must point at the chosen commit. If it does not, stop and say so.

### 12. Watch the workflows

```sh
gh run list --event release -L 3 --json databaseId,name,status,conclusion,url
gh run view <id> --json jobs --jq '.jobs[]|[.name,.status,.conclusion]|@tsv'
```

Poll until all three are done and say what each is doing meanwhile. "Publish
Android AAR" is skipped for an RC. Known wrinkle: the three "release notes" jobs
share one concurrency group and GitHub keeps only one waiting, so one can end up
cancelled. That is harmless to re-run (the job skips when its heading is already
there): give the user the run link and ask them to click "Re-run failed jobs".
For any other failure show the failing step's log (`gh run view <id>
--log-failed`) and ask how to proceed; already published artifacts stay
published, so re-running only the failed jobs is the usual answer.

### 13. Verify

Check each and report a table of expected vs found (`<v>` is the tag without `v`):

```sh
gh release view <tag> --json body,assets,isPrerelease,isDraft
curl -s https://registry.npmjs.org/@element-hq/element-call-embedded | jq '."dist-tags", .time["<v>"]'
curl -s https://registry.npmjs.org/@element-hq/element-call-component | jq '."dist-tags", .time["<v>"]'
docker manifest inspect ghcr.io/element-hq/element-call:<tag>
git ls-remote --tags https://github.com/element-hq/element-call-swift.git <v>
```

- Assets: `element-call-<v>.tar.gz`, `.sha256`, `element-call-embedded-<v>.tar.gz`,
  `.sha256`.
- Body: the sections "Docker full package", "Embedded packages" and "React
  component (experimental)", each once, below the notes from step 10.
- npm: the registry shows a new version several minutes after the workflow's
  `+ @element-hq/…@<v>` log line. A 404 right after a green run is that delay, not
  a failed publish: re-check every 30 seconds for up to ten minutes before
  reporting a problem.
- Final only: `io.element.android:element-call-embedded:<v>` on Maven Central
  (it can take a while to appear; say so rather than calling it missing).

### 14. The rest of the tracker

Explain: the template continues after publishing — deployments, smoke tests,
announcements — and these are the user's to do. Walk the remaining unticked items
of this release's section in `tracker.md` one at a time: say what the item is,
give its link and the values it needs as described under Links (for a deployment:
the workflow link and every form field with its value), wait for
the user to report the result, tick it. Check what can be checked from outside,
such as a deployed site answering with the new version. Ask before skipping an
item, and leave a skipped item unticked.

### 15. Wrap up

Hand the final `tracker.md` over for a last paste into the tracker issue.
Ask which follow-ups the user wants, one question, multi-select:

- A short announcement text (version, highlights, install lines).
- A list of what downstream apps need to bump (embedded npm for Element Web,
  SwiftPM for Element X iOS, AAR for Element X Android — the AAR only exists for a
  final).
- Nothing.

End with the release URL and a three-line summary: what was released, from which
commit, and what is still open in the tracker.
