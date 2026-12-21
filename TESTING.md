# Testing instructions

About 25 minutes in all: Setup takes 10 minutes (timed on our development site), and sections 3 to 6 about 15. While Setup runs, the public sandbox (link at the end) shows the same engine in your browser.

**Short on time (about 5 minutes after Setup):** section 3, steps 1 to 4, shows the whole path from one reversal to the reopened requests and their portal comments.

## 1. Install

Install link: https://developer.atlassian.com/console/install/7e4ee02b-1b7f-492c-8081-08848afc96ac?signature=AYABeCErvEJvC7y%2BTMlASwsbJnQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBijLmbhMa8wr2z5vcLMnytwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDITqKUy3LzM1lI8ZhAIBEIA7aPTGGzH3PWomqhCOa5EXwNI2xj0%2Bbu%2B6AvObVWJ6tAMxvEfkbatBxgNinpwvX53gSACV3%2BbFBUE0EpIAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEGicFQdYUXIr9z8ccABaAxAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMUWad8YhIpTm33ibUAgEQgDvifDmDBoxc%2BWmyRyWo%2BSQYVI98mFRJGlDLOPtntqSVA96kJJLFBAWuKVXCLbMD2TF5XoGfuiUM%2BBR3EwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEATDNDcc73LUQUv%2BY3YgsS1YAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyh1JKZ0NXKnVLyuMECARCAO1m3T13QhaA4%2Ffs9KQyEAs%2FnDF6m%2BjsOoEChK60VuRv9QVr%2BOslM%2F3OpzYZ2Qag52eYIEH5SS345r0EGAgAAAAAMAAAQAAAAAAAAAAAAAAAAAFTyOV6IRpGbCGvOCLZ6fjL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJ7dkzhX4P9TQCwRPstCr7rQrvcvcYVnJ5gvgXGdEgXLhEftbGrS4XDqxMev2%2Bgv%2BBM3geMy%2FsH%2BrAikpJCk33rDd4%3D&product=jira

- A **site admin** opens the link and installs Overturned on Jira. The site needs **Jira Service Management** and **Rovo**. Forge LLM writes the automatic rule proposal, capped at $1.00 a day per site. Without it, write the rule in the editor on the Review screen. The Rovo agent and its hearing run in Rovo, not on Forge LLM.
- **What Setup creates, and how to remove it:** one new service project (key OVT) with its own fields, workflow and request type, 240 sample requests and their sample customers. To remove everything, delete the OVT project in Jira project settings and uninstall the app. Overturned changes nothing in any other project unless you choose it in section 7.
- Why it asks for admin scopes: Setup builds the sample desk as a new service project, with its own fields, workflow and request type (`manage:jira-project`, `manage:jira-configuration`), and adds sample customers to it (`manage:servicedesk-customer`), using the request-type scopes (`read:requesttype:jira-service-management`, `write:requesttype:jira-service-management`) for its "Claim an expense" request type. `read:jira-user` lets Setup pick the site's existing users as sample requesters, and keeps the weekly personal-data report accurate. After Setup, the app reads requests, reopens the owed ones and posts one portal comment on each (`read:jira-work`, `write:jira-work`, `read:servicedesk-request`, `write:servicedesk-request`). `report:personal-data` sends Atlassian a weekly list of the account IDs it stores, so closed accounts are erased.
- It runs on Atlassian: no data leaves Atlassian, no web triggers, no outside servers.

## 2. Set up the sample desk (about 10 minutes)

1. In Jira, open **Apps**, then **Overturned**. Home shows **The full path**: six steps that tick themselves as you go through sections 2 to 5.
2. On Home, press **Set up the sample desk**. Choose **Quick, 240 requests**.
3. Setup builds a constructed desk as a new service project: fields, workflow, request type, requests and decline notes. Every request is labelled as sample data. The requests are raised by your site's existing users, so keys differ from our screenshots and video. Review and Records show each request's sample requester by name, marked "(sample)", so the people count is the same on any site. When it finishes, Setup shows a fingerprint.
4. If a step stops (for example while Jira is busy), press **Retry from the stopped step**. Steps that finished are not repeated.

## 3. Replay a reversal (about 5 minutes)

1. On Home, under **Try it on the sample desk**, press **Replay** on S1. This reverses one refused client meals request, with the approver's note.
2. Press **Open**. The proposed rule change reads "Client meals limit: $500 to $750", with three lines checked by code.
3. Press **Confirm rule**. The batch is built into four lanes, each request with its reason: **Now a yes**, **Needs a person** (the decline note gives another reason to refuse), **Not owed** and **Already handled**. On the quick desk the finding line reads "19 earlier requests from 13 people meet the updated policy, $12,117.30 in all." (people are counted by sample requester, so this holds on any site), and you can expect 19 in Now a yes, 4 in Needs a person, 3 in Already handled and about 40 in Not owed. The batch reads only requests in the category the rule changed, client meals. The How it works panel and the site read the same way, so the site's full 1,034-request desk shows 118 in Not owed; the owed requests are the same.
4. Press **Approve and reopen** (the button names the count), then **Reopen and notify** in the confirm dialog. The owed requests move to Redress review, each is linked to the reversed request, and each requester gets one portal comment.
5. To see what a requester sees: open one reopened request in Jira and use its **View request in portal** link. The comment names the policy change.
6. **Records** now lists the batch: who approved it, the policy versions, and every request with its outcome. Copy it as CSV or JSON.
   To run a scenario again, use **Setup > Build another sample desk**. Setup puts the sample policy back, so every scenario replays from the start.
7. Or reverse one yourself instead of pressing Replay. Open a Lodging request in **Declined** on the sample desk, use **Add internal note** to say why it should be approved (for example "The lodging limit is $1,800 from 1 October 2026"), then, within 15 minutes, use the **Approve on appeal** transition. Overturned reads the approver's own notes from the 15 minutes around the transition, and an internal note never reaches the requester. It appears on Home within a minute, with a proposal written from your note.

## 4. Ask the Rovo agent (about 3 minutes)

1. Open Rovo chat and pick the **Overturned** agent.
2. Ask "What reversals are waiting for a decision?", then "Explain why [key] was not reopened", with a request key copied from the **Needs a person** or **Not owed** lane on the Review screen. Keys depend on the order Jira created the requests, so they differ from site to site.
3. Expected: short answers with the lane names and the same reason text the Review screen shows. For a request in Needs a person, the agent quotes the sentence of the decline note that held it. Ask it to approve the batch: it says only a person can, and links to the Review screen.
4. If you reversed a request yourself with a note that gives no figure (section 3, step 7, for example "The lodging cap went up this year"), Home shows it as **Needs an answer**. Ask the agent "What reversals are waiting for a decision?", then answer its question, for example "For [your request's key]: the new lodging limit is $1,800, from 1 October 2026." Rovo shows the rule to confirm, then saves it as a proposal. Open it in the app: the card says it was written in Rovo chat, with the three code checks. Confirming it is still yours.
5. Optional: replay S4, confirm the rule, then ask "Hold a hearing on the latest batch". The agent argues for and against, and its conclusion appears on the batch in the app, with any suggested holds for you to decide.

## 5. A reversal that changes nothing (about 1 minute)

Replay S5, a one-off exception. The proposer answers "not a rule change", and nothing is reopened.

## 6. Sandbox, Evidence and Health

- **Sandbox**: change any limit on the sample desk, or paste your own CSV, and press **Re-decide**. It runs the same engine in the page and changes nothing in Jira.
- **A desk that is not about expenses (2 minutes)**: in Sandbox, choose **IT request desk**. Its policy has two rules of its own: a laptop refresh needs a device at least 36 months old, and admin access needs security training in the last 365 days. The first sample reversal lowers the refresh age to 30 months; press **Re-decide**. Then type the 14 words the measurement used, `leaving, leaves, last day, notice period, lease, contractor, contractors, manager, duplicate, already open, role, investigation, lost, security exception`, under **Other reasons this desk gives** and re-decide again: requests whose decline note gives one of those reasons move from Now a yes to Needs a person. Press **Add a rule of your own** to add one on any number or date column.
- **Evidence**: press **Rerun on this site** to re-decide the four rule changes on the quick desk against the labelled answers (about a minute). **Measure on Forge LLM** sends the nine approver notes, then four from the IT request desk, to the proposer and scores its answers (about 20 seconds, about $0.05).
- **Health**: background jobs, Forge LLM use against the daily cap, a self-check, and the last personal data report.

## 7. Your own desk (about 3 minutes, optional)

On **Setup**, under **Use your own desk**, press **Choose a service project** and pick any service project on your site. Overturned guesses the mapping: which fields hold the category, amount and dates, and which statuses mean refused and approved. Each field shows how many of the 25 newest requests fill it. Press **Check on 50 refused requests**. It reads them through the mapping, shows the requests as the engine sees them, and checks that a refused request can move to the reopen status. Under the policy you can add **rules of your own** on any number or date field of the project, and the words your approvers use for **other reasons**; checking again reports how many of the 50 fill each field a rule reads. Nothing is written until you press **Use this desk**. Pick the sample desk (OVT) to see a mapping where every guess is right.

## 8. MCP (optional)

A site or organization admin turns on the app's tools once in **Atlassian Administration: Apps, Sites, your site, Connected apps, Overturned, View app details**, then under Tools, **Enable tools**. Then add `https://mcp.atlassian.com/forge/7e4ee02b-1b7f-492c-8081-08848afc96ac` to any MCP client that takes a remote server, sign in when it asks, and choose your site. The Developers tab in the app lists the five tools and runs each one live.

We ran this on 20 Dec 2026 from a plain terminal outside Atlassian against our development site, with the official MCP TypeScript SDK and the client script published at https://usv240.github.io/overturned/downloads/mcp-client.mjs. The client listed the five tools; `get-batch` with `{"batch":"latest"}` returned the client meals batch with 19 in Now a yes, 4 in Needs a person, and 19 of 19 reopened; `find-refused-on-rule` returned the 12 client meals requests still refused there for going over the original $500 limit, with a note that a batch, not this tool, decides who is owed. On 21 Dec 2026 the same `get-batch` call against the production install on a clean Jira site returned the same 19 of 19 reopened, with tool names that carry no suffix. All three transcripts are at https://usv240.github.io/overturned/downloads/evidence/. On a development install Atlassian adds `_development` to each tool name.

To run it yourself: in a new folder run `npm i @modelcontextprotocol/sdk`, save `mcp-client.mjs` there, and from bash run `BRIEF=1 node mcp-client.mjs overturned 7e4ee02b-1b7f-492c-8081-08848afc96ac get-batch '{"batch":"latest"}'`. The first run writes a sign-in link to `auth-url-overturned.txt`; open it, choose your site and accept, and the call continues. In Windows PowerShell 5.1 the JSON argument loses its quotes, so use bash.

## Public site

https://usv240.github.io/overturned/ has the sandbox, which runs the same engine in your browser, and the method behind the published numbers.
