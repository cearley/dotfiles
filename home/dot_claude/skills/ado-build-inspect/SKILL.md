---
name: ado-build-inspect
description: >
  Inspect Azure DevOps pipeline builds — look up a build by number, check whether
  it passed or failed, find which steps failed, and fetch the full log output for
  any step. Use this skill whenever the user says things like "look at build #...",
  "check build 20260801.6", "why did that pipeline fail", "what does the log say",
  "examine the output of that run", or any variation of wanting to inspect an ADO
  build result. Don't generate one-off Python or curl commands from scratch — use
  the patterns in this skill directly.
---

# ADO Build Inspector

## Config

Defaults (used when the current repo isn't hosted on Azure DevOps):

```
ORG:     Contoso-Org
PROJECT: ContosoProject
```

If the current repo's `origin` is an Azure DevOps remote, take org and project from it
instead. This handles `https://[user@]dev.azure.com/ORG/PROJECT/_git/REPO`, the short
`dev.azure.com/ORG/_git/REPO` form (project = repo), `git@ssh.dev.azure.com:v3/ORG/PROJECT/REPO`,
and the legacy `ORG.visualstudio.com/[DefaultCollection/]PROJECT/_git/REPO` and
`vs-ssh.visualstudio.com:v3/ORG/PROJECT/REPO` forms. Anything else falls back to the
defaults and says so:

```bash
ORG= PROJECT=
read -r ORG PROJECT < <(git remote get-url origin 2>/dev/null | sed -nE \
  -e 's#^https://([^@/]+@)?dev\.azure\.com/([^/]+)/_git/([^/?]+).*$#\2 \3#p' \
  -e 's#^https://([^@/]+@)?dev\.azure\.com/([^/]+)/([^/]+)/_git/.*$#\2 \3#p' \
  -e 's#^git@ssh\.dev\.azure\.com:v3/([^/]+)/([^/]+)/.*$#\1 \2#p' \
  -e 's#^https://([^@/]+@)?([^.@/]+)\.visualstudio\.com/(DefaultCollection/)?_git/([^/?]+).*$#\2 \4#p' \
  -e 's#^https://([^@/]+@)?([^.@/]+)\.visualstudio\.com/(DefaultCollection/)?([^/]+)/_git/.*$#\2 \4#p' \
  -e 's#^([^@/]+@)?vs-ssh\.visualstudio\.com:v3/([^/]+)/([^/]+)/.*$#\2 \3#p')
[ -n "$ORG" ] || { ORG=Contoso-Org; PROJECT=ContosoProject; echo "origin is not Azure DevOps; using the defaults"; }
echo "ADO: $ORG/$PROJECT"
```

If the user names a different org/project, or the build lives in a project other than
the repo's, set `ORG`/`PROJECT` explicitly instead. Build numbers are date-based, so the
same number can exist in another project: always report which `ORG/PROJECT` you queried.

Get a bearer token (Azure DevOps resource `499b84ac-1321-427f-aa17-267ca6975798`). Keep it
in the shell variable; never print it, paste it inline, or use a PAT:
```bash
TOKEN=$(az account get-access-token \
  --resource 499b84ac-1321-427f-aa17-267ca6975798 \
  --query accessToken -o tsv 2>/dev/null)
[ -n "$TOKEN" ] || { echo "no Azure token: ask the user to run az login"; false; }
```

All `curl` calls use `-u ":$TOKEN"` for auth. **Shell variables don't persist between
Bash calls.** Run the config and token lines in the same command as each step, and in a
later step set `BUILD_ID=<id>` and `LOG_ID=<id>` literally from the earlier output.
Otherwise the URL becomes `/builds//logs/` and `tail` prints an error page as if it were the log.

---

## Step 1 — Resolve build number → numeric ID

Build numbers look like `20260801.6`. The REST API needs the numeric ID.

```bash
BUILD_ID=$(curl -s -u ":$TOKEN" \
  "https://dev.azure.com/$ORG/$PROJECT/_apis/build/builds?buildNumber=20260801.6&api-version=7.1" \
  | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['value'][0]['id'])")
```

---

## Step 2 — Get overall result + failed tasks

Fetch the build timeline. Parse out all failed Task records and their log IDs.

```bash
curl -s -u ":$TOKEN" \
  "https://dev.azure.com/$ORG/$PROJECT/_apis/build/builds/$BUILD_ID/timeline?api-version=7.1" \
  | python3 -c "
import sys, json
data = json.load(sys.stdin)
records = data.get('records', [])
failed = [r for r in records if r.get('result') == 'failed' and r.get('type') == 'Task']
for r in failed:
    print('FAILED:', r.get('name'), '— log ID:', r.get('log', {}).get('id',''))
    for issue in r.get('issues', []):
        print('  ', issue.get('type'), '-', issue.get('message','')[:300])
"
```

---

## Step 3 — Fetch log for a specific task

Use the log ID from Step 2. Tail the last 40 lines — the error is almost always at the bottom.

```bash
BUILD_ID=<id from Step 1>; LOG_ID=<id from Step 2>
curl -s -u ":$TOKEN" \
  "https://dev.azure.com/$ORG/$PROJECT/_apis/build/builds/$BUILD_ID/logs/$LOG_ID?api-version=7.1" \
  | tail -40
```

---

## Step 4 — Show full task timeline (all stages/jobs/tasks)

Useful for verifying a successful build end-to-end.

```bash
curl -s -u ":$TOKEN" \
  "https://dev.azure.com/$ORG/$PROJECT/_apis/build/builds/$BUILD_ID/timeline?api-version=7.1" \
  | python3 -c "
import sys, json
data = json.load(sys.stdin)
records = data.get('records', [])
for r in sorted(records, key=lambda x: x.get('order') or 0):
    t = r.get('type','')
    if t not in ('Task', 'Stage', 'Job'): continue
    result = str(r.get('result') or 'pending')
    name = r.get('name','')
    indent = '    ' if t == 'Task' else ('  ' if t == 'Job' else '')
    print(f'{indent}[{result:10}] {name}')
"
```

---

## Typical workflow

1. User says "look at build #20260801.6"
2. Resolve `ORG`/`PROJECT` and the token, then run Steps 1 + 4 together to get the ID and full timeline in one turn
3. If any tasks failed, run Step 3 for each failed log ID
4. Report findings — what failed, the relevant error lines, and any artifact the log produced that the user cares about (for example a resolved form UUID or a deployed version)

Combine steps into a single Bash command when there are no dependencies between them to keep it fast.
