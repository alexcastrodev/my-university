---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Two things that the code does not tell: **why** it is like this, and **who** it was made by. The first is solved with a one-page text. The second explains why some architectures never stay the way they were drawn.

## Use Cases

- "Why don't we use Kafka here?", for the third time this year.
- Someone wants to remove something strange, and nobody knows whether they can.
- Splitting a system among teams, or understanding why the split did not work.

## Deep Dive

### The decision record

Michael Nygard proposed the format in 2011, starting from a problem that everyone knows. Someone finds a strange decision and has two options: accept it without understanding, or change it without understanding. He suggested keeping, in the repository, one short file for each important decision: an *Architecture Decision Record*.

```markdown
# 12. Use a table as the job queue, not a message broker

Date: 2026-12-10
Status: accepted

## Context
We send about 3 emails per second. The team has four people, and nobody has
operated a broker. We already run PostgreSQL, with backup and monitoring.

## Decision
We will keep the jobs in a table and take them with FOR UPDATE SKIP LOCKED.

## Consequences
+ Creating the order and the job happens in the same transaction.
+ Nothing new to operate.
- The database receives this load too.
- If we pass 500 jobs per second, or need several consumers of the same event,
  this decision must be reviewed.
```

- **Context:** the facts that existed that day, without defending anything. It is the most valuable part, because it is what gets forgotten first.
- **Decision:** one sentence, in the active voice. "We will...".
- **Consequences:** all of them, including the bad ones. An ADR with only advantages is advertising.

The last line of the example is worth a lot: it says **when to change your mind**. Whoever arrives in two years knows whether the reason still exists.

### The rules that make it work

- **In the repository**, in `docs/adr/0012-job-queue-in-a-table.md`, and in the same PR as the code. In the wiki nobody finds it.
- **One page or two.** If it takes a whole day, nobody writes the next one.
- **Do not edit afterwards.** The decision changed? Write another one, and mark the old one: `Status: superseded by 0031`. The history is what you want to keep.
- **Record the alternatives that lost**, with one sentence on why. That is what avoids the third discussion.

### What deserves one

Nygard speaks of what affects the structure, the non-functional characteristics, the dependencies, the interfaces or the construction techniques. In practice, ask: **is it expensive to undo?** or **will someone ask why?**

| Yes | No |
|---|---|
| The database, the broker, the format of an event | The name of a class |
| "We do not use an ORM in this module" | A library used in one place |
| How we divide the system | What the linter already enforces |

If the decision can be checked, write the test too. "The domain does not depend on Spring" is one line in an ADR and one rule in ArchUnit. The text explains, and the test does not let anyone forget.

### Conway's Law

In 1968, Melvin Conway wrote that organizations that design systems are constrained to produce designs that are **copies of the communication structures** of those organizations.

The reason is simple. For two parts to talk, two people need to agree on how. Where talking is easy, the interface gets loose and the parts mix. Where it is difficult, a rigid border appears, even if it does not make sense for the product.

So a diagram with five services and one team tends to become a system with five deploys and a single block. And two teams on the same module tend to create two halves that avoid each other.

The practical consequence is to decide both together. If you want two independent services, give them to two teams that can deliver without asking the other for permission. The book *Team Topologies* calls this the inverse Conway maneuver.

### The architecture that exists, in the git log

The diagram shows the intention. The history shows what happens: files that **always change together** are one single thing, no matter what the folders say. Count, for each pair of modules, how many commits touched both.

In the Apache Kafka repository, from January 2025 to November 2026 (4,217 commits, of which I left out the 56 that touched more than 50 files):

| Pair | Commits in both | Of the module with fewer commits |
|---|---|---|
| `core` and `server` | 235 | **73%** |
| `core` and `server-common` | 104 | 54% |
| `core` and `storage` | 102 | 42% |
| `clients` and `core` | 279 | 28% |
| `clients` and `streams` | 70 | **10%** |

Almost three quarters of the changes in `server` needed `core` too: for now, they are one module in two folders. `streams`, on the other side, changes practically on its own. If you had to divide this project between two teams, this table says where to cut, and where not to.

To do it in yours, the raw data comes from one command:

```bash
git log --no-merges --since=2025-01-01 --name-only --format=format:@@
```

Each block after `@@` is a commit. Take the first folder of each file, and count the pairs. Leave out the giant commits: reformatting everything connects everything.

Moving together is not always wrong. Test and code should. Two **services** with separate deploys should not.

### Using both

When dividing something, write in the ADR **who will take care of each part**. If the answer is "the same people", ask what the separation buys. And when the history shows two modules glued together, there are two honest exits: join them, or find out which concept is missing between the two.

## Trade-offs

- **ADRs grow old.** That is on purpose: they are a diary, not documentation of the current state. For that, keep an updated diagram and the index with the status of each one.
- **Do not write 40 in retrospect.** Start with the next decision, plus the two or three that everybody asks about.
- **It does not replace the conversation.** An ADR opened as a PR is a good place to discuss it. Written afterwards, by one person, it only communicates.
- **Conway's Law is an observation, not a sentence.** Small teams with good boundaries inside the code live well with a modular monolith.
- **Changes in common say where to look, not what to do.** A pair can be high because of one single project last year. Look at the commits before proposing a reorganization.

## Documentation Links

- [Michael Nygard: Documenting Architecture Decisions (2011)](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions) - doc
- [Melvin Conway: How Do Committees Invent? (1968)](https://www.melconway.com/Home/Committees_Paper.html) - doc
- [Architectural Decision Records (templates and tools)](https://adr.github.io/) - doc
