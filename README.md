# Overturned: public site

The public site for Overturned, a Jira Service Management app for any desk that decides against written rules, with an expense desk as the worked example. When an approver reverses one refused request, Overturned finds the earlier requests the corrected rule now approves, shows why each one is now a yes, and reopens them after one person approves.

This repository holds the built site only. It has four pages:

- **Home**: how it works, the nine sample reversals run live by the real engine in your browser, and the measured results.
- **Sandbox**: run the engine on the sample desk or your own CSV file. Your file stays in your browser.
- **Developers**: the five read-only MCP tools, the client config, two open skills, and a live call.
- **Method**: how the labelled sample desk was built, the ground truth, the measurement and its limits.

Every figure on the pages is computed by the engine when the site is built, and the build stops if it disagrees with the published measurement. The data files are in `downloads/`.

All sample data is constructed. No real people or expenses.

The site sets no cookies, runs no analytics and makes no requests to other sites.

## Picture credits

- "Account-book of Thomas Mister", Wellcome Collection, CC BY 4.0, via Wikimedia Commons. Converted to greyscale.
- "Accounts Book, Holmes McDougall (4203789636)" by Edinburgh City of Print, CC BY 2.0, via Wikimedia Commons. Converted to greyscale.
- "Receipt Book - The Embassy Cake Shop, 1938", public domain, via Museums Victoria. Converted to greyscale.

Font: Hanken Grotesk, SIL Open Font License.
