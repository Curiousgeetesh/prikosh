# The PriKosh Owner's Manual

*Written for the owner who built this with prompts, not code — everything explained in plain words. Read top to bottom once; come back to any section when you need it.*

---

## 1. What you own

**PriKosh** (https://prikosh.netlify.app) is a website that analyses Indian mutual funds. A visitor can search any of 37,000+ schemes, see its returns and risk, backtest a SIP between any two real dates, check whether two funds secretly own the same stocks, and read what every financial ratio means in one plain line ("Explain mode").

You own three things, in three places:

| Thing | Where it lives | What it is |
|---|---|---|
| **The code** | github.com/Curiousgeetesh/prikosh | The master copy — the recipe |
| **The website** | prikosh.netlify.app | The cooked dish visitors eat |
| **The workshop** | The `kosh` folder on your Mac | Your local copy for making changes |

The golden rule that makes everything below make sense: **GitHub is the source of truth.** The website is just a snapshot of what's on GitHub. Change GitHub → the website updates itself. Your Mac folder is only a workbench.

---

## 2. How it actually works (the 5-minute version)

### There is no server

Most websites have a computer somewhere running their "brain". PriKosh doesn't. When someone opens it, their own browser downloads the app (a bunch of JavaScript files) and **their own device does all the maths** — every return, every chart, every SIP calculation happens on the visitor's phone or laptop.

Why this matters to you: nothing can crash, there's nothing to hack, nothing to pay for, and a million visitors just means a million browsers each doing their own homework.

### The two kinds of data

**Live data (updates itself daily):** NAVs — the daily price of each fund. When a visitor opens a fund page, their browser asks a free public service (MFAPI, which republishes the official AMFI data) for that fund's full price history, and computes everything from it on the spot. Fund houses publish new NAVs every evening; the site picks them up automatically. *You never touch this.*

**Baked data (updates itself monthly):** Some things can't be fetched live — which funds lead each category, and what stocks each fund holds (fund houses disclose portfolios once a month). So a small robot script (the "pipeline") collects all of it and bakes it into files that ship with the website. A scheduled robot re-runs this on the 10th of every month. *You never touch this either.*

### The journey of a change

```
You edit code on any computer
        ↓  git push  (= "send to GitHub")
GitHub receives it and its robot (GitHub Actions) wakes up:
        ↓  runs 20 automatic tests (if any fail, the site is NOT touched)
        ↓  builds the website files
        ↓  publishes them to Netlify
prikosh.netlify.app is updated — about 2 minutes, no human involved
```

This robot is why you never "deploy" manually: **push = publish.**

---

## 3. A map of the folder (what's inside `kosh`)

You only ever need to know these, in plain words:

| Place | Plain meaning |
|---|---|
| `src/pages/` | The screens — Home, FundDetail, Leaders, Compare, Overlap, Calculators, Tax, Guide. One file per screen. |
| `src/components/` | Reusable pieces — the search box, charts, cards, the animated backdrop. |
| `src/lib/analytics.ts` | **The calculator.** Every formula (CAGR, XIRR, Sharpe, overlap…) lives here and nowhere else. |
| `src/lib/explain.ts` | **The voice.** All the one-line plain-language explanations shown by Explain mode. Want to reword one? It's here. |
| `src/styles/tokens.css` | **The look.** Every colour, font and spacing rule. Change the brand colour here, it changes everywhere. |
| `src/data/` | The baked monthly data (rankings, portfolios, factsheets). The robot rewrites these — don't edit by hand. |
| `scripts/pipeline/` | The robot scripts that create the baked data. |
| `.github/workflows/` | The robots' instructions: `deploy.yml` (publish on every push) and `refresh-data.yml` (monthly data refresh). |
| `docs/` | Deeper technical documentation (architecture, data sources, every formula's definition). |
| `CLAUDE.md` | The briefing Claude Code reads automatically every session — it's how a "new" Claude already knows this project. |

Everything else (`node_modules`, `dist`, config files) is machinery — ignore it.

---

## 4. The story of how it was built (so you understand the *method*)

This is the repeatable process, useful for your next project too:

1. **Research first, build second.** Before any code, the reference sites were dissected and — critically — every data source was *verified with real requests*. The biggest discoveries: NAV data has a free open API; portfolio holdings don't (so they must be pre-collected); a search API quirk (whole words only) that later explained a real bug.
2. **Design as a decision, not a default.** A brand (PriKosh, "See clearly. Invest calmly."), a colour system (indigo + marigold), fonts, and one signature idea: every number explained in plain words.
3. **The engine before the face.** All the maths was written first as pure, testable functions — then screens were built on top.
4. **Never trust, always verify.** 20 automatic tests check every formula against hand-computed answers, and a special test recomputes returns from raw data and compares them with independently published numbers. A robot browser opens every page and fails the build on any error. This is why "it looks right" was never the standard — "it's proven right" was.
5. **Deploy as automation, not an event.** GitHub + Actions + Netlify wired so that publishing is a side-effect of saving. Boring on purpose.

The lesson worth keeping: **vibe-coding works when every claim gets verified against reality** — real API calls, real tests, real browser runs. The prompts steered; the checks kept it honest.

---

## 5. How to make a change (from your Mac)

**The easy way — ask Claude:**

```
cd ~/kosh
claude
```

Describe the change in plain words ("make the hero heading bigger", "add a new sample fund chip"). When Claude finishes and you're happy with it locally, publish:

```
git add -A
git commit -m "describe what changed"
git push
```

Two minutes later it's live. (Claude can run these three commands for you too — just say "publish it".)

**The manual way — VS Code:**

1. Open VS Code → File → Open Folder → Home → `kosh`
2. In its terminal (Ctrl+`): `npm run dev` → preview at http://localhost:5173, updates as you save
3. Edit files (use the map in section 3 to find things)
4. Publish with the same three git commands above

**Safety net:** if you push something broken, the tests fail on GitHub and **the live site is not touched** — it keeps serving the last good version. You literally cannot break the public site with a bad push.

---

## 6. How to work from ANY other computer

One-time setup on the new machine (Mac/Windows/Linux):

1. Install **Node.js** (nodejs.org, LTS version), **Git** (git-scm.com), and optionally **VS Code** and **Claude Code**
2. Install GitHub's tool and log in — a browser opens, you approve:
   ```
   npm install -g gh || brew install gh     # or download from cli.github.com
   gh auth login
   ```
   (Log in as **Curiousgeetesh** — the repo is private, so this is the key to the door.)
3. Get the code and set it up:
   ```
   gh repo clone Curiousgeetesh/prikosh
   cd prikosh
   npm install
   ```

That's it. From then on, on that machine:

```
git pull        # ALWAYS first — grab the latest version
claude          # or edit in VS Code, npm run dev to preview
git add -A && git commit -m "what changed" && git push    # publish
```

The `git pull` habit matters when you work from multiple computers — it syncs down whatever was pushed from elsewhere (including the robot's monthly data commits).

Note: `CLAUDE.md` travels with the code — so Claude on the new machine is instantly as informed as Claude here.

---

## 7. Continuing with Claude (today's session, next month's session)

- **Always start Claude from inside the project folder** — that's what gives it the right context:
  ```
  cd ~/kosh && claude
  ```
- `claude --continue` → reopens your **most recent** conversation exactly where it left off
- `claude --resume` → shows a **list of past conversations** to pick from
- A **fresh** session is fine too: it reads `CLAUDE.md` automatically (the live URL, the commands, the release checklist, the data quirks) — so you don't need to re-explain the project, ever. Just say what you want done.

---

## 8. Routine care (the honest maintenance list)

| When | What | Who does it |
|---|---|---|
| Daily | New NAVs appear on the site | Nobody — automatic in the browser |
| Monthly (10th) | Rankings/portfolios/factsheets refresh + redeploy | The GitHub robot |
| Yearly (after Feb budget) | Read the Tax page, ask Claude to update any changed rules | You + Claude, ~10 min |
| Rarely | A free data API changes its format | Site keeps serving last good data; ask Claude to fix (~20 min) |

**Health checks when curious:**
- Is the site up? → open prikosh.netlify.app
- Did the robots run? → github.com/Curiousgeetesh/prikosh → **Actions** tab (green ✓ = fine; red ✗ = open it, read the log, or paste it to Claude)
- Want a data refresh *now* instead of waiting for the 10th? → Actions tab → "Monthly data refresh" → **Run workflow**

---

## 9. Glossary (the ten words that demystify everything)

- **Repository (repo)** — a project folder with a full memory of every change ever made
- **Commit** — a saved snapshot with a note ("changed hero text")
- **Push / Pull** — send your commits up to GitHub / bring GitHub's latest down to you
- **Build** — turning source code into the compact files browsers actually load (`npm run build`)
- **Deploy** — putting those files on the public internet (our robot does it on every push)
- **CI / GitHub Actions** — robots that run your checklists (test → build → deploy) on GitHub's computers
- **Netlify** — the host; a global network of servers that hands your files to visitors from a location near them
- **API** — a website for programs instead of people; how the browser asks "what's this fund's NAV history?"
- **NAV** — a fund's once-a-day price; the raw material for every number on the dashboard
- **Pipeline** — our robot script that collects monthly data and bakes it into the site

---

*One sentence to remember above all: GitHub is the truth, push means publish, and the robots do the rest.*
