// The "i" registry (DESIGN.md 12.4). Every control the app draws names one of
// these ids; a missing id fails the TypeScript build, and scripts/check-info.mjs
// checks each entry's length and wording.
export type InfoEntry = { title: string; what: string; why: string; more?: string };

export const INFO = {
  // Navigation
  'nav.home': {
    title: 'Home',
    what: 'Shows the reversal waiting for a decision, and the sample scenarios you can replay.',
    why: 'The one thing that needs you is always one click from here.',
  },
  'nav.reversals': {
    title: 'Reversals',
    what: 'Every reversal Overturned has seen on this desk, newest first, with where each one stands.',
    why: 'Nothing is reopened until a person reviews the reversal, so each one stays listed until it is decided.',
  },
  'nav.records': {
    title: 'Records',
    what: 'Every batch an approver confirmed: the rule change, who approved it, and what happened to each request.',
    why: 'A record lets anyone check later what was put right, by whom and when.',
  },
  'nav.evidence': {
    title: 'Evidence',
    what: 'The accuracy measurement on the labelled sample desk, and a button to rerun it on this site.',
    why: 'You can check the published figures yourself instead of taking them on trust.',
  },
  'nav.sandbox': {
    title: 'Sandbox',
    what: 'Runs the engine on a preset or on your own CSV, inside this browser.',
    why: 'You can see what Overturned would do with your data before it touches a single request.',
  },
  'nav.developers': {
    title: 'Developers',
    what: 'How to call Overturned from your own agent through the Rovo MCP server, with a live call.',
    why: 'Your own tools can read reversals and batches without a separate API key.',
  },
  'nav.health': {
    title: 'Health',
    what: 'Recent job runs, Jira calls, retries and AI spend, with a self-check.',
    why: 'You can see that it is working, and why, without opening the logs.',
  },
  'nav.setup': {
    title: 'Setup',
    what: 'Builds the sample desk, or connects Overturned to your own service project.',
    why: 'Overturned needs to know which requests, fields and statuses to read before it can help.',
  },

  // Home
  'home.open': {
    title: 'Open',
    what: 'Opens the review of this reversal: the rule it changed and every earlier request the change affects.',
    why: 'Nothing is reopened until a person has looked at the batch and approved it.',
  },
  'home.openBatch': {
    title: 'Open batch',
    what: 'Opens the review of the reversal behind the newest batch: its rule change, every row, and what was reopened.',
    why: 'You can check the last remediation in full from Home, and Records keeps every batch.',
  },
  'home.path': {
    title: 'The full path',
    what: 'Six steps that show everything Overturned does on the sample desk. Each is ticked from what has really happened on this site.',
    why: 'You can see in one place what you have tried and what is left.',
  },
  'home.replay': {
    title: 'Replay',
    what: 'Plays this recorded reversal on the sample desk, as if the approver had just reversed the request.',
    why: 'You can watch the whole flow on known data, and compare the result with the answer key.',
  },
  'home.trick': {
    title: 'Should change nothing',
    what: 'A reversal where the approver changed their mind for a reason that is not a rule change.',
    why: 'A careful tool proposes no batch here. These scenarios check that it does not invent one.',
  },
  'home.setupSample': {
    title: 'Set up the sample desk',
    what: 'Creates a service project with 240 constructed expense claims and their decisions.',
    why: 'You can try every scenario without touching real requests.',
  },
  'home.moreScenarios': {
    title: 'Show all scenarios',
    what: 'Lists every scenario on the sample desk, including the ones that should change nothing.',
    why: 'The first four change a rule. The other five check that Overturned changes nothing when a reversal is a one-off.',
  },
  'home.howItWorks': {
    title: 'How it works',
    what: 'Four steps from scenario S1 on the sample desk, drawn like the screens they come from, with the figures the engine produced.',
    why: 'You can see the whole path, from one reversal to every reopened request, before you try it.',
  },
  'home.factCfpb': {
    title: 'CFPB complaint figures',
    what: 'Counted from the public CFPB database: groups of the same company, issue, sub-issue and month where some complaints got money back and others got an explanation.',
    why: 'It shows inconsistency; it does not prove any one refusal should have been paid. Two January groups hold 23% of the refusals.',
  },
  'home.factFca': {
    title: 'FCA guidance',
    what: 'DISP 1.3.3 R asks firms to find the root cause of complaints. DISP 1.3.6 G says they should consider customers who did not complain.',
    why: 'DISP 1.3.6 G is guidance, not a rule. Overturned is a tool and does not give legal advice.',
  },
  'home.factApache': {
    title: 'Apache Jira example',
    what: 'BCEL-105 was refused in 2015 and fixed in 2019, and the request was never updated. One reader found it while labelling Apache issues by hand.',
    why: 'It is one example, not a count of requests owed. It is also why a person approves every batch.',
  },

  // Review
  'review.back': { title: 'All reversals', what: 'Goes back to the list of reversals.', why: 'Your place on this reversal is kept; nothing is lost by leaving.' },
  'review.confirm': {
    title: 'Confirm rule',
    what: 'Makes this rule change the current policy, as a new version. The batch of earlier requests it approves is built next.',
    why: 'The AI only proposes. A person decides that the written rule really changed.',
  },
  'review.edit': { title: 'Edit rule', what: 'Opens the rule editor so you can set the rule, the new value and the date yourself.', why: 'You know your policy better than any model. Code checks whatever you write.' },
  'review.notRule': { title: 'Not a rule change', what: 'Closes this reversal with your reason. No other request is looked at.', why: 'Some reversals are one-off decisions, and those should change nothing else.' },
  'review.retry': { title: 'Ask the proposer again', what: 'Sends the approver\'s note to the proposer again.', why: 'Useful after the daily AI limit resets, or after the note was changed.' },
  'review.addNote': { title: 'Add the note', what: 'Saves your sentence as the reason for the reversal and asks the proposer to read it.', why: 'The rule can only come from what the approver said.' },
  'review.effective': {
    title: 'Applies from',
    what: 'The date the new rule took effect. Only requests submitted on or after it are looked at.',
    why: 'A rule that changed on 1 September does not cover a request refused in July.',
  },
  'review.checks': {
    title: 'Checked by code',
    what: 'Plain code checks the rule against the policy and the reversed request, whoever wrote it.',
    why: 'A rule that does not explain the reversal cannot be confirmed.',
  },
  // Batch: the lanes and the decision panel
  'lane.owed': { title: 'Now a yes', what: 'Requests whose fields broke the old rule and meet the updated one, with no other reason to refuse in the decline note.', why: 'These are the people owed a yes. Approving reopens exactly this list.' },
  'lane.held': { title: 'Needs a person', what: 'Requests that meet the updated rule, but whose decline note gives another reason, or a reason the app cannot place.', why: 'Free text can hold a request back but never add one. A person reads the note and decides.' },
  'lane.notOwed': { title: 'Not owed', what: 'Requests still refused under the updated rule, submitted before it applied, or refused for a reason the fields do not show.', why: 'Overturned only reopens a request when its fields meet the updated policy.' },
  'lane.handled': { title: 'Already handled', what: 'Requests reopened by an earlier batch, or already paid through a later request.', why: 'Nobody is paid twice.' },
  'batch.hold': { title: 'Hold', what: 'Moves this request to "Needs a person", with your reason.', why: 'You can keep any request out of the batch. The reason is recorded on the request.' },
  'batch.release': { title: 'Release', what: 'Moves this request back to "Now a yes", with your reason.', why: 'After reading the note, you decide it gives no other reason to refuse. The reason is recorded on the request.' },
  'batch.approve': { title: 'Reopen and notify', what: 'Reopens every request in "Now a yes" into Redress review, links it to the reversed request and posts a comment to its requester.', why: 'One decision by a person, recorded on every request it touches.' },
  'panel.none': { title: 'Overturned', what: 'Overturned has not detected, held or reopened this request.', why: 'When it does, the panel shows what happened and why.' },
  'panel.record': { title: 'The record on the request', what: 'Every step Overturned takes on a request is written to the request itself.', why: 'The record stays with the request even if Overturned is removed.' },
  'own.section': { title: 'Use your own desk', what: 'Maps a service project you already run, so Overturned watches its reversals and re-decides its refusals.', why: 'The same engine and the same safety rules run on your requests, not only on the sample desk.' },
  'own.start': { title: 'Choose a service project', what: 'Lists the service projects on this site.', why: 'Nothing is read from a project until you pick it.' },
  'own.fields': { title: 'Fields', what: 'Which of the project fields hold the category, amount and dates. Receipt and pre-approval are optional.', why: 'A rule whose field is not mapped is never used to reopen a request, so a gap can only hold requests back.' },
  'own.statuses': { title: 'Statuses', what: 'Which statuses mean refused and approved, and where reopened requests go.', why: 'A move from refused to approved is what Overturned watches for.' },
  'own.check': { title: 'Check on 50 refused requests', what: 'Reads the 50 newest refused requests through your mapping and shows what the engine sees. Nothing changes.', why: 'You see gaps in your data before any request is re-decided.' },
  'own.policy': { title: 'Policy', what: 'The limits your refused requests were decided under, one per category, plus the receipt, window and pre-approval rules.', why: 'A reversal changes one of these rules; the engine compares each request with the policy before and after.' },
  'own.rules': { title: 'Rules of your own', what: 'Thresholds on any other field of this desk: a number at most or at least a limit, or the days between two dates. Each can apply to one category.', why: 'Desks write rules the four built-in kinds cannot show, such as device age or notice given. A reversal can then change one of these too.' },
  'own.addRule': { title: 'Add a rule of your own', what: 'Adds a rule on another field of this desk. Up to five.', why: 'The engine checks the rule against the project fields before the desk is saved.' },
  'own.removeRule': { title: 'Remove', what: 'Takes this rule out of the policy you are about to save.', why: 'A rule you remove no longer counts against any request.' },
  'own.guardTerms': { title: 'Other reasons this desk gives', what: 'Words your approvers use when a request is refused for a reason its fields do not show, such as contractor or lease. They are added to the built-in list, which knows expense reasons such as alcohol or a corporate card.', why: 'A decline note naming one of them is held for a person instead of being reopened. On the IT test desk, with fresh notes, Now a yes went from 36 of 43 truly owed to 36 of 36.' },
  'evidence.fieldRules': { title: 'Beyond expenses', what: 'The engine and the decline-note guard on a constructed IT request desk with two rules the desk set itself, scored against the generator\'s own labels.', why: 'It shows the method runs on rules of any desk\'s own, and that the guard needs the desk\'s words for other reasons. It is constructed data, not a real desk.' },
  'own.save': { title: 'Use this desk', what: 'Saves the mapping as the desk for this site and the policy as a new version.', why: 'From now on, a reversal on this project starts a review. Nothing is reopened until a person approves a batch.' },
  'sandbox.desk': { title: 'Desk', what: 'Chooses the requests to re-decide: the sample desk, the quick desk, the IT request desk with rules of its own, or a CSV you paste.', why: 'You can see what Overturned would do with your own data before it touches a single request.' },
  'sandbox.csv': { title: 'Read the CSV', what: 'Reads the pasted CSV in this page and uses it as the desk.', why: 'Your file is read here and is not sent anywhere or stored.' },
  'sandbox.policy': { title: 'Policy before the change', what: 'The limits the requests were refused under. Change any of them to match your own policy.', why: 'The re-decision compares each request with the policy before and after the change.' },
  'sandbox.change': { title: 'Rule change', what: 'The rule that changed, its new value, the date it applies from, and the day of the reversal.', why: 'Start from one of the nine sample reversals, or set any change you want to test.' },
  'sandbox.run': { title: 'Re-decide', what: 'Runs the engine on every earlier refusal on this desk and sorts each into the four lanes, with a reason.', why: 'The same engine builds the real batch, so this shows what a batch would hold. Nothing changes in Jira.' },
  'sandbox.ownRules': { title: 'Rules of your own', what: 'Thresholds on the other columns of this desk: a number at most or at least a limit, or the days between two date columns.', why: 'You can test a rule your desk writes that the four built-in kinds cannot show, on your own CSV.' },
  'sandbox.addRule': { title: 'Add a rule of your own', what: 'Adds a rule on another column of this desk. Up to five.', why: 'The rule then appears in the rule change list below, so you can re-decide on it.' },
  'sandbox.removeRule': { title: 'Remove', what: 'Takes this rule out of the policy in this page.', why: 'Requests are then no longer checked against it.' },
  'sandbox.guardTerms': { title: 'Other reasons this desk gives', what: 'Words, separated by commas, that mean a request was refused for something its fields do not show, such as contractor or lease.', why: 'A decline note naming one is held for a person. Try it on the IT request desk: the built-in list knows expense reasons, not IT ones.' },
  'sandbox.copyCsv': { title: 'Copy CSV', what: 'Copies every re-decided request, with its lane and reason, as CSV.', why: 'You can check the result in a spreadsheet or share it with your team.' },
  'sandbox.copyJson': { title: 'Copy JSON', what: 'Copies the policy, the change, the counts and every row as JSON.', why: 'A complete, machine-readable copy of this run.' },
  'records.open': { title: 'Open', what: 'Shows the full record of this batch: the rule change, the policy versions, who approved it, and every request with its outcome.', why: 'Anyone can see what was reopened and why, long after the batch ran.' },
  'records.back': { title: 'All records', what: 'Goes back to the list of batches.', why: 'Nothing changes by leaving a record.' },
  'records.csv': { title: 'Copy CSV', what: 'Copies every row of this batch, with its lane, reason and outcome, as CSV you can paste into a spreadsheet.', why: 'Finance and audit teams can check the batch in their own tools.' },
  'records.json': { title: 'Copy JSON', what: 'Copies the whole record, including timings and the list fingerprint, as JSON.', why: 'A complete, machine-readable copy for audit or other systems.' },
  'records.jira': { title: 'Open in Jira', what: 'Opens the reopened requests in Jira search, where Jira can export them in its own formats.', why: 'You can check each request where your team already works.' },
  'batch.hearing': { title: 'Hearing', what: 'The conclusion of a hearing held on this batch in Rovo chat, where the agent argued for and against approving it.', why: 'A second look before you approve. It suggests holds; only you hold rows or approve.' },
  'batch.cancel': { title: 'Cancel', what: 'Stops reopening after the requests already in progress.', why: 'Requests already reopened stay reopened, and the record says where it stopped.' },
  'batch.rebuild': { title: 'Build the batch', what: 'Reads every earlier refusal again and sorts it into the four lanes under the confirmed rule.', why: 'Useful if the build stopped, or if requests changed since it ran.' },
  'editor.rule': { title: 'Rule', what: 'The rule that changed: a category limit, the receipt threshold, the submission window, the training pre-approval threshold, or one of the rules this desk set itself.', why: 'Overturned re-decides earlier requests only on rules their fields can show.' },
  'editor.value': { title: 'New value', what: 'The rule\'s new value, in dollars, days, or the unit of a rule of your own.', why: 'Earlier refusals are re-decided against exactly this number.' },
  'editor.save': { title: 'Check and save the rule', what: 'Runs the code checks and saves the rule as the proposal for this reversal.', why: 'Nothing changes on any request until a person confirms the rule and later approves the batch.' },
  'editor.cancel': { title: 'Cancel', what: 'Closes the editor without saving.', why: 'The proposal stays as it was.' },

  // Developers
  'dev.enable': { title: 'Turn on the tools', what: 'External MCP access is off until a site or organization admin switches on the Overturned tools for this site.', why: 'Admins decide which apps outside agents can reach.' },
  'dev.url': { title: 'Server URL', what: 'The address of the Overturned tools on the Atlassian MCP server. It is the same on every site.', why: 'Your client signs in through Atlassian, so you never handle an API key.' },
  'dev.signin': { title: 'Sign in', what: 'The client opens an Atlassian consent screen where you pick a site and approve the tools.', why: 'Each call runs as you, so you only see requests your Jira permissions allow.' },
  'dev.copyUrl': { title: 'Copy URL', what: 'Copies the MCP server URL to the clipboard.', why: 'Paste it into the remote server settings of your client.' },
  'dev.copyConfig': { title: 'Copy config', what: 'Copies a client config block with the server URL.', why: 'Many MCP clients read this shape from a settings file.' },
  'dev.run': { title: 'Run live call', what: 'Runs the chosen tool on this desk as you, through the same handler an MCP client or Rovo chat calls.', why: 'You see the exact request and response before you connect an agent.' },
  'dev.copyJson': { title: 'Copy response', what: 'Copies the response JSON to the clipboard.', why: 'Useful for writing tests or prompts against real output.' },

  // Setup
  'setup.projectKey': {
    title: 'Project key',
    what: 'The key of the new service project Setup will create, for example OVT.',
    why: 'Setup only builds a new project. It never changes a project it did not create.',
  },
  'setup.preset': {
    title: 'Desk size',
    what: 'Quick loads 240 requests in about five minutes. Full loads the 1,034 requests the published figures were measured on.',
    why: 'Quick keeps every scenario intact. Full reproduces the measurement exactly.',
  },
  'setup.start': {
    title: 'Build the sample desk',
    what: 'Creates the project, fields, workflow and request type, then loads the requests and their decisions.',
    why: 'Each step runs in the background and is recorded, so you can leave this page and come back.',
  },
  'setup.retry': {
    title: 'Retry',
    what: 'Runs Setup again from the step that stopped. Finished steps are not repeated.',
    why: 'A step can stop on a site setting; once it is fixed, Setup carries on where it was.',
  },
  'setup.another': {
    title: 'Build another sample desk',
    what: 'Builds a second sample desk under a new project key and makes it the desk Overturned watches, with the sample policy (version 1).',
    why: 'Each scenario replays once per desk. Earlier desks, their batches and records stay, and earlier policies stay in the version history.',
  },
  'setup.fingerprint': {
    title: 'Fingerprint',
    what: 'A SHA-256 hash of every request\'s key, status, category, amount, dates, receipt and reference, read back from Jira.',
    why: 'When it matches the published hash, this site holds exactly the data the figures were measured on.',
  },

  // Stack strip
  'stack.customUi': { title: 'Forge Custom UI', what: 'Draws these screens inside Jira.', why: 'The app looks and behaves like the rest of Jira, in light and dark.' },
  'stack.functions': { title: 'Forge functions', what: 'Run the engine, the checks and every Jira call.', why: 'The code runs on Atlassian, so request data stays on the platform.' },
  'stack.events': { title: 'Forge events', what: 'Tell Overturned when an approver moves a request out of Declined.', why: 'A reversal is noticed within a minute, without anyone pressing a button.' },
  'stack.queue': { title: 'Forge Queue', what: 'Runs the long jobs: Setup, scanning refusals and reopening requests.', why: 'Long work continues in the background and resumes after the time limit.' },
  'stack.kvs': { title: 'Forge KVS', what: 'Stores the desk config, policy versions, batches and records.', why: 'Everything Overturned keeps stays in Atlassian storage for this site.' },
  'stack.llm': { title: 'Forge LLM', what: 'An Atlassian-hosted Claude model that reads the approver\'s note and proposes the changed rule; code checks it and a person confirms it. The hearing runs in Rovo chat.', why: 'The AI runs inside Atlassian, so request data never leaves the platform.' },
  'stack.jsm': { title: 'Jira Service Management', what: 'Holds the requests, their decisions and the customer portal.', why: 'Overturned works on the desk your team already uses.' },
  'stack.rest': { title: 'Jira REST', what: 'Reads requests and fields, and reopens requests when a batch is approved.', why: 'Every change goes through the same rules and permissions as a person.' },
  'stack.rovoAgent': { title: 'Rovo agent', what: 'Answers questions about reversals, holds a hearing in Rovo chat, and can propose the rule a reversal is waiting for. A person confirms every save.', why: 'You can ask about a batch in plain words where you already work.' },
  'stack.rovoSkills': { title: 'Rovo skills', what: 'Teach the agent how to remediate a reversal and run a hearing.', why: 'The agent follows the same steps as the app.' },
  'stack.rovoActions': { title: 'Rovo actions', what: 'Let the agent find refused requests, preview a rule change, read batches and explain outcomes.', why: 'The agent reads and previews; approving and reopening stay with a person.' },
  'stack.mcp': { title: 'Rovo MCP', what: 'Exposes read-only tools to your own agents through Atlassian\'s MCP server.', why: 'Developers sign in with OAuth instead of handling an API key.' },
  'stack.ads': { title: 'Atlassian Design System', what: 'Provides the components, type and colour tokens on every screen.', why: 'The app follows your Jira theme and stays readable in light and dark.' },
  // Health
  'health.lastEvent': {
    title: 'Last event received',
    what: 'How long ago Jira last told Overturned about a status change on this desk.',
    why: 'If requests are moving but this stays old, the event trigger is not reaching the app and the hourly sweep is catching up.',
  },
  'health.running': {
    title: 'Jobs running',
    what: 'Background jobs working now or waiting for their turn: batch builds, reopening and scans.',
    why: 'A job that stays here a long time without progress is restarted by the hourly sweep.',
  },
  'health.spend': {
    title: 'AI spend today',
    what: 'What Forge LLM has cost on this site since midnight UTC, against the daily cap.',
    why: 'Calls stop before they would pass the cap. A person can always write the rule instead.',
  },
  'health.failed': {
    title: 'Stopped jobs',
    what: 'Jobs that stopped in the last 24 hours, for example after rate limits or two restarts with no progress.',
    why: 'Each one can be retried from the jobs table. It resumes from where it stopped.',
  },
  'health.selfcheck': {
    title: 'Self-check',
    what: 'Checks the desk config, fields, statuses, both transitions, your permissions, storage, Forge LLM, the sweep and the jobs.',
    why: 'Each item passes or says what to fix. It reads only, apart from one test value in storage.',
  },
  'health.retry': {
    title: 'Retry',
    what: 'Queues the stopped job again. It picks up from its last checkpoint and never repeats a finished step.',
    why: 'Reopening a request twice, or posting a comment twice, cannot happen.',
  },
  'health.scan': {
    title: 'Start scan',
    what: 'Reads the chosen requests through the same search the batch build uses, and records rows, time, Jira calls and rate limits.',
    why: 'It shows how the app performs on this site. It changes nothing on any request.',
  },
  'health.scanScope': {
    title: 'What to read',
    what: 'The refused requests on this desk or on another project, or every issue on the site as the day-1 test read them.',
    why: 'Larger reads show how the app copes with a big desk.',
  },
  'health.scanProject': {
    title: 'Project key',
    what: 'The key of the project to read, for example FIN for the full sample desk.',
    why: 'Its refused requests are read with the same statuses as this desk.',
  },
  // Evidence
  'evidence.published': {
    title: 'Published measurement',
    what: 'The figures from the labelled sample desk, where the right answer for every request was written down before the engine ran.',
    why: 'Each number comes from a run anyone can repeat with npm run measure. Nothing is extrapolated.',
  },
  'evidence.rerun': {
    title: 'Rerun on this site',
    what: 'Reads the quick sample desk from Jira and re-decides the four rule scenarios, then compares Now a yes with the labels.',
    why: 'It shows the engine gives the same answers on a live site as offline. It only reads.',
  },
  'evidence.proposer': {
    title: 'The rule proposer on Forge LLM',
    what: 'The model reads a reversed request with its decline note and the approver note, and says whether a written rule changed. Code then checks the answer against the policy.',
    why: 'The model only proposes. A person confirms every rule before any request is re-decided, so this shows how often that proposal is already right.',
  },
  'evidence.proposerRun': {
    title: 'Measure on Forge LLM',
    what: 'Asks the model about each of the nine labelled reversals, then four on the IT request desk, one call each, and scores the answers.',
    why: 'It needs a Jira administrator because it uses AI credit. Each call counts toward the daily limit shown on Health.',
  },
  'health.applyKey': {
    title: 'Project key',
    what: 'The key for the new apply-test project. It must not exist yet.',
    why: 'The test reopens 200 requests there, so the demo desk keeps its state.',
  },
  'health.applyDesk': {
    title: 'Build the apply-test desk',
    what: 'Creates a project with 231 constructed requests, 200 of which a $500 to $750 meals limit change makes owed.',
    why: 'The reopening job can then be timed on 200 rows. Only a Jira administrator can start it.',
  },
  'health.applyBatch': {
    title: 'Build the batch',
    what: 'Reads the test desk and its decline notes through the production search, and sorts every refusal under the meals change.',
    why: 'The batch is what a person approves. It changes nothing on any request.',
  },
  'health.applyApprove': {
    title: 'Approve and reopen',
    what: 'Starts the production reopening job on the test desk: transition, link, public comment and audit entry for each request.',
    why: 'Its time, Jira calls and rate-limit retries are the apply measurement.',
  },
  'health.applyBack': {
    title: 'Not now',
    what: 'Leaves the batch ready without reopening anything.',
    why: 'You can approve it later from here.',
  },
} as const satisfies Record<string, InfoEntry>;

export type InfoId = keyof typeof INFO;
