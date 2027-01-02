---
name: release
description: Guide a maintainer through an Element Call release (release candidate, final or hotfix), explaining each step and asking for every choice. With `status`, report whether branch, tracker ticket, release and deployments are in sync.
argument-hint: "[version, e.g. v0.31.0-rc.1] | status [version or tracker issue]"
disable-model-invocation: true
---

Arguments (may be empty): $ARGUMENTS

You are walking a maintainer through a release. They decide and click, you
explain, check and prepare.

The mode is decided first, before any command:

- Arguments start with `status` → [Status mode](#status-mode).
- Arguments name a version → the [Steps](#steps) for that version.
- No arguments → ask, as the very first thing: "Status check or new release?"
  with exactly those two options. Run nothing before the answer.

## Rules

- One step at a time, in order. Before each step say in two or three sentences
  what it does and why, then show what you found.
- Every choice goes to the user through `AskUserQuestion`: recommendation first,
  and what each option leads to. Never pick a default silently.
- Read-only commands (`git fetch`, `gh … view/list`, `curl` on a public site) run
  without asking.
- For a browser action give numbered instructions with the exact values and wait
  until the user says it is done. Then verify what you can from outside and ask
  them to confirm what you cannot see.
- Never move or delete a tag or a published release. If a published release is
  wrong, the fix is a new version; say so and stop.
- Scratch files go in `agent-workspace/release-<version>/`: `notes.md` (release
  notes), `tracker.md` (tracker body), `description.md` (corrected release
  description).
- If a step fails, show the output and ask how to continue. Do not skip ahead.

## Access: read-only on purpose

The recommended setup is a fine-grained `gh` token with resource owner
`element-hq` and read-only permissions (Contents, Issues, Pull requests, Actions)
on `element-call` and `voip-internal`; a token owned by a personal account cannot
see `voip-internal`. A release is then never fully automated: every write on
GitHub is a click or a paste the maintainer makes in the web UI, with text you
prepared. Do not ask for or suggest a token with write access, and if the token
has it, still hand writes over unless the user tells you in this session to do
them yourself.

Such a token cannot generate release notes, see draft releases, create or edit a
release, re-run a workflow, label a PR or edit an issue, and it sees only the
repositories it was given. Do not spend calls on those; when the tracker is out
of reach, the user pastes it.

Git is the one exception, because `git push` uses the maintainer's SSH key. You
may propose to create and push a release branch or a tag. Each push is its own
question naming the ref and the commit (sha and subject), with "I do it in the
web UI" as the other option:

```sh
git push origin <sha>:refs/heads/release-vX.Y.Z   # new branch, no checkout needed
git tag <tag> <sha> && git push origin <tag>      # new tag
```

Only refs that do not exist on the remote yet; never force, never to `main`. A
pushed tag triggers nothing by itself but fixes the commit of its release, so
treat it like the publish question.

## Hand-over

Text for the user to paste, always in this order:

1. Write it to a scratch file and show it; for a changed body, the diff.
2. Give the link where that text lives (see [Links](#links)) and say where on the
   page it goes and what it replaces.
3. Tell the user to open the link first, then ask "Copy to clipboard?" Yes / No.
4. On yes copy it (`pbcopy < file`; `wl-copy` or `xclip -selection clipboard` on
   Linux) and confirm it is ready to paste. On no, leave the clipboard alone.

Never copy without that yes: it overwrites what the user had copied. Read a body
again just before handing over its replacement, so nobody's edit is pasted over.
Text from the user comes pasted into the chat, or from the clipboard (`pbpaste`)
after asking.

## Links

Whenever you name something the user can open — a release, tag, branch, commit,
PR, issue, workflow run, deployed site — give its link, written out with this
release's values. Every browser action starts from the link that lands closest to
it, with as much pre-filled as GitHub allows.

| For                      | Link                                                                                                                                    | Then                                          |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Tracker, existing issue  | `https://github.com/element-hq/voip-internal/issues/<n>`                                                                                | "…" on the first comment → Edit → replace all |
| Tracker, new issue       | `https://github.com/element-hq/voip-internal/issues/new?template=release-element-call.md&title=Element+Call+X.Y.Z+release`              | check the title, submit                       |
| New draft release        | `https://github.com/element-hq/element-call/releases/new?tag=<tag>&target=release-vX.Y.Z&title=<tag>&prerelease=1`                      | step 6; drop `prerelease=1` for a final       |
| Published release        | `https://github.com/element-hq/element-call/releases/edit/<tag>`                                                                        | replace the description, "Update release"     |
| Draft release            | its own edit link, visible only to the user: ask once, reuse                                                                            | paste at the place you name                   |
| Backport PR              | `https://github.com/element-hq/element-call/compare/release-vX.Y.Z...<branch>?quick_pull=1&title=<url-encoded title>&labels=<PR-label>` | paste the body, create                        |
| PR label fix             | `https://github.com/element-hq/element-call/pull/<n>`                                                                                   | "Labels" in the sidebar                       |
| Release branch in the UI | `https://github.com/element-hq/element-call/branches`                                                                                   | "New branch", source the tag or commit        |
| Re-run of a publish job  | the run's `url` from `gh run list --json url`                                                                                           | "Re-run failed jobs"                          |

Short text can go into the link itself (`&body=<url-encoded text>` on the
new-issue, new-release and `quick_pull` forms) while the link stays under about
6000 characters; then skip the clipboard question.

Deployments: link the deploy workflow's own page, taken from the tracker item for
that environment. GitHub cannot pre-fill a "Run workflow" form, so list every
field of the form under the link, in the tracker's order, each with the exact
value (environment, tag). Add the workflow's run list, the deployed site and each
smoke-test URL the tracker gives.

## What a release is here

Publishing a GitHub release is the whole trigger. There is no version bump commit:
`package.json` stays at `0.0.0` and the tag name is the version. Publishing starts
three workflows, each of which also appends its own section to the description:

| Workflow                         | Publishes                                                                                                                                    | Appends                          |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `publish.yaml`                   | Full package: tarball + sha256 on the release, Docker image `ghcr.io/element-hq/element-call:<tag>` and `:latest` (also for an RC)           | "Docker full package"            |
| `publish-embedded-packages.yaml` | Embedded tarball + sha256, npm `@element-hq/element-call-embedded`, Android AAR on Maven Central (final only), a tag on `element-call-swift` | "Embedded packages"              |
| `publish-component.yaml`         | npm `@element-hq/element-call-component`                                                                                                     | "React component (experimental)" |

The tag shape decides the npm dist-tag: `vX.Y.Z` → `latest`, `vX.Y.Z-rc.N` → `rc`,
anything else → `other`. npm versions, Maven Central artifacts and the Swift tag
cannot be taken back.

A branch `release-vX.Y.Z` is cut from `main` for the first RC (for a hotfix: from
the previous final's tag) and every tag of that version is its tip. Fixes land on
`main` first and reach the branch as PRs titled `[backport] …`, each with its one
`PR-*` label. The final is normally the very commit of the last RC.

## The release tracker

The team's process is the tracker template in the private
`element-hq/voip-internal` repo, `.github/ISSUE_TEMPLATE/release-element-call.md`;
one tracker issue per version follows it from the first RC to the announcement.
The template is the source of truth and lists steps this skill only points at
(deployments, smoke tests, announcements). Where it disagrees with this skill,
follow the template and tell the user, so the skill can be fixed. Its contents
are internal — never copy them into this repository.

Read the template from the remote branch of the user's local clone (ask for the
path; suggest `../voip-internal` if it exists), so their working tree is not
touched; without a clone the user pastes it:

```sh
git -C <clone> fetch origin
git -C <clone> show origin/main:.github/ISSUE_TEMPLATE/release-element-call.md
git -C <clone> ls-tree -r --name-only origin/main | grep -i release   # if it moved
```

Read the issue with `gh issue view <n> -R element-hq/voip-internal --json body
--jq .body`. To update it, build `tracker.md` from the issue as it is now: tick
what is verifiably done, fill in placeholders (tag names, backport links, a
duplicated "Release Candidate N" section), add items the template has gained.
Leave an item that is ticked but not true as it is and name it, unless the user
says to untick it. Then hand it over.

## Checks

Shared by status mode and the steps. `<v>` is the tag without `v`. Fetch first:
`git fetch origin --tags --prune`.

**Branch**

```sh
git ls-remote --heads origin release-vX.Y.Z
git tag --list 'vX.Y.Z*'
git log --oneline <newest-tag>..origin/release-vX.Y.Z    # not yet released
git cherry -v origin/main origin/release-vX.Y.Z          # not on main
gh pr list --base release-vX.Y.Z
```

The branch exists, every tag of the version is on it and the newest is its tip.
A commit that is not on `main` should be a backport whose fix is on `main` under
another sha; name the ones with no counterpart.

**CI on a commit**

```sh
gh run list --commit <full-sha> --json name,event,status,conclusion,url
gh api repos/element-hq/element-call/commits/<full-sha>/check-runs --paginate \
  --jq '.check_runs[]|[.name,.status,.conclusion]|@tsv'
```

Use the full sha; an abbreviated one returns nothing. On `main` every push runs
the tests and dry-runs the embedded and component packaging. Lint runs on PRs
only, and a release-branch merge commit has no push run: look at the PR that
produced it (`gh pr checks <n>`).

**Release**

```sh
git ls-remote --tags origin <tag>
gh release view <tag> --json name,body,assets,isPrerelease,isDraft,targetCommitish
gh release list -L 3
gh run list --event release -L 3 --json databaseId,name,headBranch,status,conclusion,url
gh run view <id> --json jobs --jq '.jobs[]|[.name,.status,.conclusion]|@tsv'
curl -s https://registry.npmjs.org/@element-hq/element-call-embedded | jq '."dist-tags", .time["<v>"]'
curl -s https://registry.npmjs.org/@element-hq/element-call-component | jq '."dist-tags", .time["<v>"]'
docker manifest inspect -v ghcr.io/element-hq/element-call:<tag>    # and :latest, same digest
git ls-remote --tags https://github.com/element-hq/element-call-swift.git <v>
```

- The tag is on the chosen commit; the release is published with the flags its
  tag shape demands, titled like the tag, and the right release is Latest.
- Three publish runs, all successful. "Publish Android AAR" is skipped for an RC.
  The three "release notes" jobs share a concurrency group, so one can end up
  cancelled; re-running it is harmless.
- Assets: `element-call-<v>.tar.gz`, `element-call-embedded-<v>.tar.gz`, and a
  `.sha256` for each.
- Description: the changelog with a "Full Changelog" link comparing the right two
  tags, the hand-written parts of `notes.md`, and each appended section exactly
  once with install lines naming this version.
- npm shows a new version several minutes after a green run. A 404 right after it
  is that delay: re-check every 30 seconds for up to ten minutes.
- Final only: `io.element.android:element-call-embedded:<v>` on Maven Central,
  which can also take a while.

**Deployments**

The deployed version is baked into the main bundle:

```sh
js=$(curl -sL https://<host>/ | grep -oE '/assets/index-[A-Za-z0-9_-]+\.js' | head -1)
curl -s "https://<host>$js" | grep -oE 'Element Call v[0-9]+\.[0-9]+\.[0-9]+(-rc\.[0-9]+)?'
```

Check each environment the tracker names against what it expects there: the RC
environment on the newest RC, production on the final once the "Release" section
is reached, others with the lag the tracker states. A host that cannot be reached
from this machine is "not checkable", as are deploy runs the token cannot read.
After the user starts a deployment, poll every 30 seconds for up to ten minutes
and report when the version switches. Smoke tests are the user's: ask for their
result before ticking the item.

## Status mode

`/release status [version or tracker issue]` answers: is everything in sync? It
checks the branch, the tracker ticket, the release and the deployments, reports,
and then offers help with each thing that is out of sync. The checks change
nothing; every fix waits for a yes.

**Which release.** Take the version or the tracker issue (number or link) from
the arguments. If neither was given, ask, offering the open trackers
(`gh issue list -R element-hq/voip-internal --state open --search "Element Call release in:title"`)
and the newest version among the tags. A tracker's title gives the version; a
version finds its tracker by title. Nothing else is asked before the report.

**Areas.** Run the [Checks](#checks), with every tag of the version under
Release and the CI of the branch tip under Branch. For the ticket, compare:

- Each tracker item, ticked or not, with what the checks show — in both
  directions: ticked but not true, and true but not ticked.
- One "Release Candidate N" section per RC tag, with the tag name filled in.
- "Issues & backports" against the merged `[backport]` PRs on the branch.
- The issue against the current template, for items it lacks.
- Open release blockers, from the search the template links to.

**Report.** Open with one line for the whole release, e.g. "24/31 in sync". Then
one table per area (Branch, Ticket, Release, Deployments) with the columns item,
expected, found, verdict (in sync / out of sync / not checkable). Directly above
each table put its count as `3/10 (in sync)`: rows in sync over all rows, "not
checkable" ones included in the total. End with a list "To bring in sync",
ordered by what blocks the next tracker item, naming who does what where.

**Follow-up.** Go through that list and propose the fix for each item, one
question per fix, always with "Skip"; a skipped item stays in the list.

- **Missing release branch:** propose to push it, from the version's newest tag
  or else a commit the user names. A local `release-vX.Y.Z` is pushed only if it
  points there; say where it points.
- **Missing tag:** only when its tracker item is the next open one and no GitHub
  release exists for it, propose to tag the release branch tip. A tag on the
  wrong commit is reported, never fixed.
- **Tracker out of sync:** update it as described under the release tracker.
- **Release description mismatch:** build `description.md` from the published
  one — restore a missing hand-written part, drop a duplicated section, fix a
  stale install line, nothing else — and hand it over. If a workflow's section is
  missing because its job did not run, re-running the job is the fix instead.
- **Failed or cancelled publish job:** give the run link for "Re-run failed jobs".
- **Deployment behind:** give the deployment links and values, then poll.
- **Wrong flags, a missing artifact, anything published wrongly:** propose no
  fix. Say what a correction would take, usually a new version.

Then run the checks again and show the report with the new counts next to the
old ones.

## Steps

### 1. Preflight

```sh
gh auth status
git fetch origin --tags --prune
gh release list -L 10
git branch -r --list 'origin/release-v*' --sort=-committerdate | head -5
```

Summarise the latest final, any RC series in flight and the release branches. Ask
whether a draft release is already on the releases page; the token cannot see it.

### 2. Tracker

Read the template in full and tell the user where it differs from these steps.
Then ask:

- **New tracker** (first RC, hotfix): the user creates it from the new-issue
  link. Keep the template body as `tracker.md`.
- **Existing tracker** (next RC, final): read it, check every ticked item against
  the [Checks](#checks) and report any that does not hold. List items the
  template has gained and ask whether to add them.

From here on, tick each completed item in `tracker.md` and hand the body over at
the natural pauses: after publishing, after verification and at the end.

### 3. Kind and version

Ask the kind: **first RC** of a new version, **next RC** of a series in flight,
**final** promoting the last RC, or **hotfix** on a released final.

Propose the version that follows. For a new version, list what merged since the
last final by label (`gh pr list --state merged --base main --json
number,title,labels,mergeCommit`, keeping PRs whose merge commit is not an
ancestor of the last tag) and ask minor or patch; features or breaking changes
argue for minor. Check a version named in the arguments against that. Ask the
user to confirm the exact tag: it must match `^v\d+\.\d+\.\d+(-rc\.\d+)?$` and not
exist yet; explain the `other` dist-tag for any other shape.

### 4. Branch and commit

Ask which commit gets tagged:

- First RC: `origin/main` HEAD or an earlier commit on `main`. Mention approved
  PRs that are about to merge and would miss the RC.
- Next RC: the head of `release-vX.Y.Z`.
- Final: the last RC's commit (recommended), or the branch head if it has moved —
  those extra commits never had an RC.
- Hotfix: a new `release-vX.Y.Z` from the previous final's tag.

Show `git log --oneline <previous-tag>..<commit>` so the user sees what ships. If
the branch does not exist, ask whether you push it or the user creates it in the
UI, then verify it points at the chosen commit.

For a next RC, final or hotfix, ask whether anything still has to land on the
branch; for a final, first show the open release blockers and ask the user to
confirm none are left. Per item ask how — cherry-pick of a `main` PR, or a fix
written for the branch — prepare it locally on `<handle>/backport-<topic>` and
run the gates from `AGENTS.md`. The user pushes it and opens the PR from the
backport link, with the body handed over, and merges it. Then show the log again
and record issue, `main` fix and backport in the tracker.

### 5. Readiness of the commit

```sh
git show <commit>:package.json | grep '"matrix-js-sdk"'
npm view matrix-js-sdk dist-tags
```

Say whether the pin is a tagged js-sdk release or a `github:…#<sha>` pin (both
have shipped) and whether something newer exists. Ask: release with this pin, or
bump first — a PR like any other, then back to step 4.

Then check CI on the commit, report anything red, running or missing and ask: go
on, wait, or stop.

### 6. Draft and notes

GitHub generates the changelog from PR labels using `.github/release.yml`:
`PR-Task` PRs are left out, unlabelled ones land in "Others". A draft is private,
creates no tag and triggers nothing.

Ask first, since all three are fields on the same form:

- What the notes compare against: the previous RC (recommended for a later RC) or
  the previous final (recommended for a first RC, a final and a hotfix).
- Pre-release: yes for an RC, no for a final or hotfix.
- "Latest": yes for a final or hotfix on the newest line, otherwise no.

The user opens the new-draft link, checks tag, target (the release branch, whose
tip must still be the chosen commit) and title, sets "Previous tag" by hand —
GitHub's default is often wrong — clicks "Generate release notes", sets the two
checkboxes, clicks **Save draft** and pastes the notes back. Save them as
`notes.md`; the first line names the commit they were generated at, which must be
the chosen one.

Show a count per category, then ask in turn:

- Entries under "Others" or in the wrong category: the user fixes the PR's label
  and regenerates, or leaves it.
- Changes hosts must react to, whatever their label: new or removed widget
  capabilities, URL parameters, config keys, component props. Read the PR
  descriptions of anything that smells like one. Offer a hand-written upgrade
  note above the list, a relabel to `PR-Breaking-Change`, both, or neither.
- Security fixes, a dependency bump worth calling out, or a summary on top. The
  user dictates or approves the wording; do not invent advisory ids or name
  affected hosts you have not checked.

Put approved text into `notes.md` and hand it over for the draft. Do not add the
sections the workflows append.

### 7. Publish

The point of no return. Restate in one table: tag, commit (sha and subject), the
two flags, and exactly what gets published for this tag shape — including that
Docker `:latest` moves even for an RC and that a final spends Maven Central
quota. Ask for an explicit yes, with "keep as draft" and "delete the draft" as
the other options. On yes the user clicks **Publish release**. Confirm that the
tag exists on the chosen commit; if it does not, stop and say so.

### 8. Watch and verify

Poll the three publish runs until they are done, saying what each is doing. For a
cancelled "release notes" job give the re-run link. For any other failure show
the log (`gh run view <id> --log-failed`) and ask how to proceed; published
artifacts stay published, so re-running only the failed jobs is the usual answer.

Then run the Release checks and report a table of expected against found.

### 9. The rest of the tracker

The template continues with deployments, smoke tests and announcements, which
are the user's to do. Walk the remaining unticked items of this release's section
one at a time: say what it is, give its links and values, wait for the result,
check what can be checked from outside, tick it. Ask before skipping an item and
leave a skipped one unticked.

### 10. Wrap up

Hand over the final `tracker.md`. Ask which follow-ups the user wants,
multi-select:

- A short announcement text (version, highlights, install lines).
- What downstream apps need to bump: embedded npm for Element Web, SwiftPM for
  Element X iOS, the AAR for Element X Android (final only).
- Nothing.

End with the release link and three lines: what was released, from which commit,
and what is still open in the tracker.
