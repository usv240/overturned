# Overturned

**When one refusal is reversed, Overturned finds everyone refused under the same rule and reopens their requests.**

A Jira Service Management app on Atlassian Forge, built for Codegeist 2026 (Business Teams, Best Agents). It uses Forge LLM, a Rovo agent, Rovo MCP and the JSM customer portal.

- **Site and sandbox (no install):** https://usv240.github.io/overturned/
- **Testing guide and install link:** [TESTING.md](TESTING.md)
- **Demo video:** https://youtu.be/VhAHUqSMfpM
- **Devpost:** https://codegeist2026.devpost.com/

## What it is

An approver reverses one refused request, for example a client dinner refused for going over a $500 meals limit, because the policy had already moved the limit to $750. Overturned reads the rule that changed, finds every earlier request refused under the old rule, explains each one, and reopens them after one person approves. Forge LLM proposes the rule, code checks it three ways, and a person confirms it.

## Who it is for

Teams that run a Jira Service Management desk that says yes or no against written rules: finance (expense claims, the demo), IT (access and hardware requests, the second sample desk), HR, refunds and complaints.

## The problem

When one refusal is reversed, everyone refused under the same old rule is still waiting, and most of them never appealed. Nothing in Jira connects one reversal to the refusals it implies.

- On the constructed sample desk, one appeal is won on a $640 client dinner. Thirteen colleagues had 19 requests refused under the same old limit and are still out $12,117.30.
- In the public [CFPB Consumer Complaint Database](https://www.consumerfinance.gov/data-research/consumer-complaints/), 43,372 US checking and savings complaints from 2025 were closed with an explanation and no money, in the same company, issue, sub-issue and month in which 8,269 others got money back. [inconsistency.mjs](downloads/evidence/inconsistency.mjs) rebuilds the figure from the public API ([result](downloads/evidence/result.json)). This shows inconsistent outcomes, not that any one refusal should have been paid.
- UK guidance asks for this work: [FCA DISP 1.3.3 R](https://www.handbook.fca.org.uk/handbook/DISP/1/3.html) asks firms to find the root cause of complaints, and DISP 1.3.6 G (guidance, not a rule) says they should consider the customers who did not complain.
- It happens on public Jira too: Apache [BCEL-105](https://issues.apache.org/jira/browse/BCEL-105) was closed Won't Fix in 2015, the same problem was fixed in 2019 as [BCEL-267](https://issues.apache.org/jira/browse/BCEL-267), and BCEL-105 still says Won't Fix.

## Features

1. **Spots the reversal.** A Jira event trigger, with an hourly sweep as a backstop, notices when an approver moves a refused request to approved.
2. **Reads why.** Forge LLM reads the reversed request, its decline note and the approver's note, and proposes the rule that changed: "Client meals limit: $500 to $750, from 1 Sep 2026". A one-off exception proposes nothing. A note with no figure becomes a question for a person.
3. **Checks it in code.** The old value matches the current policy, the reversed request passes under the new rule, and the effective date is not after the reversal. A person then confirms the rule.
4. **Re-decides every earlier refusal.** A deterministic engine puts each one in a lane with a plain reason: Now a yes, Needs a person, Not owed, Already handled. If a decline note gives a second reason, such as alcohol on the bill, the request is held for a person, never reopened.
5. **Reopens after one approval.** One click moves the owed requests to Redress review, links each to the reversal and posts one portal comment each requester can see, stating the new rule. Every write is recorded on the request and in a batch record (CSV or JSON).
6. **Rovo agent.** Answers questions about reversals and batches, holds a hearing on a batch (for and against, before a person approves), and writes the rule a waiting reversal needs from the approver's answer in chat. It cannot confirm a rule, approve a batch or message a requester.
7. **MCP tools.** Five read-only tools for your own agents through Atlassian's MCP server: `find-refused-on-rule`, `preview-redecision`, `get-batch`, `explain-request`, `remediation-summary`. Two SKILL.md files are published for third-party agents.
8. **Your own desk.** Setup maps any service project (fields for category, amount and dates; statuses for refused and approved) and reads 50 refused requests through the mapping before anything is saved. A desk can add up to five rules of its own on any number or date field.
9. **Sample desk, Records, Evidence and Health.** Setup builds a labelled sample desk of 240 requests. Records keeps every batch, Evidence reruns the measurement on your site, and Health shows background jobs, Forge LLM spend against the daily cap and the weekly personal data report. An issue panel shows what Overturned did on each request.
10. **Sandbox.** The public site runs the same engine in your browser on the sample desk, an IT request desk or your own CSV. Your file stays in your browser.

## Architecture

Everything runs on Atlassian Forge: no egress, no web triggers, no outside servers.

```mermaid
flowchart TB
    subgraph site["Your Jira Service Management site"]
        desk["Service desk requests<br/>and the customer portal"]
        ui["Overturned app page and issue panel<br/>Custom UI with Atlaskit"]
        chat["Rovo chat<br/>Overturned agent, 2 skills"]
    end

    subgraph forge["Overturned on Forge"]
        detect["Reversal detection<br/>issue-updated trigger and hourly sweep"]
        resolver["Resolver"]
        actions["7 Rovo actions<br/>5 read, 2 save after the person confirms"]
        queues["Forge queues<br/>setup, propose, batch, reopen"]
        llm["Forge LLM<br/>rule proposer, capped at $1 a day"]
        engine["Deterministic engine<br/>re-decides each refusal into lanes"]
        kvs[("Forge KVS<br/>settings, reversals, batches")]
        privacy["Weekly personal data report"]
    end

    mcp["Atlassian MCP server<br/>5 read-only tools"]
    outside["Your own agents and MCP clients"]

    desk -- "Declined to Approved" --> detect
    detect --> queues
    ui --> resolver
    resolver --> queues
    queues --> llm
    queues --> engine
    queues -- "reopen, link, portal comment" --> desk
    resolver --> kvs
    queues --> kvs
    chat --> actions
    outside --> mcp --> actions
    actions --> engine
    actions --> kvs
    privacy --> kvs
```

A person stays in the loop twice: once to confirm the rule, and once to approve the batch before anything reaches a requester.

## Install and test

The full guide is [TESTING.md](TESTING.md): what Setup creates and how to remove it, the Rovo agent, the sandbox, your own desk and MCP. You need a Jira site with Jira Service Management and Rovo, and a site admin to install.

Install link (production):
https://developer.atlassian.com/console/install/7e4ee02b-1b7f-492c-8081-08848afc96ac?signature=AYABeCErvEJvC7y%2BTMlASwsbJnQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBijLmbhMa8wr2z5vcLMnytwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDITqKUy3LzM1lI8ZhAIBEIA7aPTGGzH3PWomqhCOa5EXwNI2xj0%2Bbu%2B6AvObVWJ6tAMxvEfkbatBxgNinpwvX53gSACV3%2BbFBUE0EpIAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEGicFQdYUXIr9z8ccABaAxAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMUWad8YhIpTm33ibUAgEQgDvifDmDBoxc%2BWmyRyWo%2BSQYVI98mFRJGlDLOPtntqSVA96kJJLFBAWuKVXCLbMD2TF5XoGfuiUM%2BBR3EwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEATDNDcc73LUQUv%2BY3YgsS1YAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyh1JKZ0NXKnVLyuMECARCAO1m3T13QhaA4%2Ffs9KQyEAs%2FnDF6m%2BjsOoEChK60VuRv9QVr%2BOslM%2F3OpzYZ2Qag52eYIEH5SS345r0EGAgAAAAAMAAAQAAAAAAAAAAAAAAAAAFTyOV6IRpGbCGvOCLZ6fjL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJ7dkzhX4P9TQCwRPstCr7rQrvcvcYVnJ5gvgXGdEgXLhEftbGrS4XDqxMev2%2Bgv%2BBM3geMy%2FsH%2BrAikpJCk33rDd4%3D&product=jira

The 5 minute path, after install and Setup (about 10 minutes):

1. Open **Apps, Overturned**, press **Set up the sample desk** and choose **Quick, 240 requests**.
2. On Home, under **Try it on the sample desk**, press **Replay** on S1, then **Open**. The rule card reads "Client meals limit: $500 to $750", with three lines checked by code.
3. Press **Confirm rule**. Expect 19 in Now a yes, 4 in Needs a person, 3 in Already handled and about 40 in Not owed.
4. Press **Approve and reopen**, then **Reopen and notify**. The 19 requests move to Redress review and each requester gets one portal comment.

No install? The [sandbox](https://usv240.github.io/overturned/sandbox/) runs the same engine in your browser.

## Measured results

On a constructed desk of 1,034 expense requests, with the right answer for each written down before the engine ran:

- Across four rule changes, 72 requests in Now a yes, $43,604.90 owed to 23 people. All 72 were owed and none was missed.
- Five approver notes that are one-offs or fixes produced no actions.
- The proposer on Forge LLM matched 9 of 9 decisions, and the 3 rules it wrote were exact in value and date, for $0.034 in all.
- On 106 decline notes written by an AI that never saw its word list, the second-reason guard held 39 of 46 second reasons and lost no owed request ([GUARD-BLIND.md](downloads/evidence/GUARD-BLIND.md)).
- On one live site, 50,709 issues were read in 190 seconds, and 200 requests were reopened and commented in 107 seconds.

The [method page](https://usv240.github.io/overturned/method/) explains how the desk was built and each figure's limits. [FIELD-RULES.md](downloads/evidence/FIELD-RULES.md) covers rules a desk sets itself.

## What is in this repository

This repository holds the Forge app's source and the public site (GitHub Pages) with the files it links to.

| Path | What it is |
|---|---|
| `app/` | The Forge app: manifest, backend, Custom UI, skills and measurement scripts. See [app/README.md](app/README.md) |
| `index.html`, `sandbox/`, `developers/`, `method/`, `assets/` | The built site: home, sandbox, developers and method pages |
| `TESTING.md` | Testing instructions and the install link |
| `downloads/overturned-engine.js` | The re-decision engine the Forge app runs, as one ES module |
| `downloads/skills/` | The two SKILL.md files: `overturned-remediation` and `overturned-hearing` |
| `downloads/mcp-client.mjs` | The MCP client used for the transcripts in `downloads/evidence/` |
| `downloads/evidence/` | CFPB script and result, guard and field-rule reports, MCP transcripts |
| `downloads/*.json`, `downloads/*.csv` | Sample desks, scenarios and the labelled answers |

All sample data is constructed. No real people or expenses. The site sets no cookies, runs no analytics and makes no requests to other sites.

## License

MIT. See [LICENSE](LICENSE).

## Credits

- "Account-book of Thomas Mister", Wellcome Collection, CC BY 4.0, via Wikimedia Commons. Converted to greyscale.
- "Accounts Book, Holmes McDougall (4203789636)" by Edinburgh City of Print, CC BY 2.0, via Wikimedia Commons. Converted to greyscale.
- "Receipt Book - The Embassy Cake Shop, 1938", public domain, via Museums Victoria. Converted to greyscale.
- Font: Hanken Grotesk, SIL Open Font License.
