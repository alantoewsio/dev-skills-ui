# dev-skills UI

A desktop app for the projects a person works on with the dev-skills plugin. It shows each project's branches, pull requests, Issues and Ideas, and runs the plugin's skills in the user's own Claude or Codex.

These are the UI's own terms. The ones it shares with the skills, such as **Idea**, **Idea status**, **Issue**, **Ticket**, **Score** and **UAT plan**, are defined in the [skills repo's glossary](https://github.com/alantoewsio/skills/blob/main/GLOSSARY.md) and mean the same here.

## Language

**Projects page**:
The page that lists every **Known project**, shown when no project is open.
_Avoid_: homepage, home

**Project registry**:
The app's own record of the projects it has been opened on, kept apart from the projects themselves.
_Avoid_: known projects list, project list

**Known project**:
A project with an entry in the **Project registry**.
_Avoid_: added project, registered project

**Skill run**:
One skill started from the dev-skills UI, with every turn of the exchange that follows, until the skill finishes or the user stops it. It works in the project through the user's own Claude or Codex.
_Avoid_: action (a write the UI makes itself), run (on its own, which means a CI run), session

**Build run**:
The **Skill run** that implements a groomed **Idea**, started by the user's click. Unlike every other Skill run it works with the harness's own tools, in a copy of the project of its own, and its **Permission mode** decides which of its actions are put to the user to allow or deny. It ends with a pull request open and the Idea in `uat`.
_Avoid_: build (on its own, which means compiling), implementation session

**Permission mode**:
How much a **Build run**'s harness may do without asking the user, chosen from the choices that harness offers and remembered per project. The other **Skill runs** have none, since they never ask.
_Avoid_: approval mode, approval policy (Codex's own setting, which is only part of it)

**Setup run**:
The **Skill run** of `/setup-dev-skills`, started from a project's Status page. Unlike every other Skill run it is about the project, not an **Idea**, and it writes what the skill writes in the project's own folder, as it would from the terminal. A project has at most one at a time.
_Avoid_: onboarding, setup wizard, graphical setup

**Round**:
The questions a **Skill run** asks together. Each question is answered on its own, by accepting its recommended answer or by giving another; the next Round comes only after this one is answered. While a Round is open, the skill may add questions to it or revise one; a revised question keeps its earlier wording, marked as replaced, so nothing changes unseen. A Skill run may take many Rounds, or none.
_Avoid_: form, batch

**Lookup**:
A fact-finding branch of a **Skill run**, started while a **Round** is open. When it finishes it may add questions to that Round or revise them; the Round cannot be answered until every Lookup has finished.
_Avoid_: sub-agent (a harness mechanism), research (a skill)

**Side chat**:
Messages between the user and a **Skill run** that are not answers to a **Round**: the skill's framing and findings, and anything the user asks or tells it along the way.
_Avoid_: chat (on its own), comment

**Grooming update**:
An **Idea**'s grooming **Skill run** taken up again after the Idea's name or description changed, to review what it has asked and been told against the new wording. It revises the open **Round**, or asks a new Round of only the questions the change affects, keeping the answers that still stand. It never changes the Idea's **Idea status**.
_Avoid_: re-groom, regrooming

**Grooming record**:
An **Idea**'s unfinished grooming as it is saved in the project's repo, so that another machine can take it up. It holds the **Rounds**, the answers, the **Side chat**, and the drafts and edits not yet published. One machine holds it at a time; the others can only read it until they take it over.
_Avoid_: sync, backup, session

## Relationships

- A **Skill run** runs exactly one skill and holds any number of **Rounds**; a **Round** holds one or more questions
- An **Idea** has at most one unfinished **Skill run**; a project has at most one unfinished **Setup run**
- A **Lookup** belongs to one **Skill run** and reports into its open **Round**
