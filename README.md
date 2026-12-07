# GrantFlow AI

Build a standalone web app called GrantFlow OS.

Purpose:

GrantFlow OS helps businesses, nonprofits, and founders find grants, organize company documents, generate grant application drafts, assign tasks to team members, and track every grant from discovery to approval.

The app must be built cleanly, securely, and without fake demo data. All buttons, links, forms, uploads, dashboards, and navigation must work properly.

BRAND STYLE:

Premium, modern, luxury business dashboard.

Colors: black, charcoal, gold, platinum, white.

Design should feel clean, serious, high-trust, and professional.

MAIN STRUCTURE:

1. AUTHENTICATION

Create secure login and account creation.

User must create an account before accessing the dashboard.

Include forgot password, email verification, and role-based access.

2. DASHBOARD

After login, user sees main dashboard with:

- Total grants found

- Grants applied

- Upcoming deadlines

- Approved grants

- Pending applications

- Companies/organizations created

- Tasks due

- Recent activity

3. COMPANY / ORGANIZATION MANAGEMENT

User can create multiple companies or organizations.

Each company profile should include:

- Company name

- Entity type: For-profit, nonprofit, foundation, LLC, corporation

- EIN

- Website

- Address

- Contact email

- Phone number

- Founder/owner name

- Mission statement

- Services/programs

- Target population

- Funding needs

- Grant focus categories

Example companies:

- Sweet Home Private Care LLC

- Pathways of Hope Foundation

4. SECURE DOCUMENT VAULT

Each company must have its own private document vault.

Document categories:

- Grant proposals

- EIN documents

- Business license

- 501(c)(3) documents

- Financial statements

- Budgets

- Program descriptions

- Founder bio

- Impact reports

- Insurance documents

- Certifications

- Contracts

- Other uploads

IMPORTANT SECURITY:

Documents must be lockable.

Admin/Owner can choose document access level:

- Owner only

- Admin only

- Grant writer access

- Team view only

- No access

Not every team member should see all documents.

Each uploaded document should show:

- File name

- Category

- Uploaded by

- Upload date

- Company attached to

- Access permissions

- Lock status

- Download/view button based on permission

5. TEAM MANAGEMENT

Owner can invite team members.

Roles:

- Owner

- Admin

- Grant Manager

- Grant Writer

- Reviewer

- Viewer

Permissions:

Owner: full access to everything.

Admin: manage companies, grants, documents, and team.

Grant Manager: manage grant pipeline and tasks.

Grant Writer: view assigned grants and documents they are allowed to access.

Reviewer: review application drafts only.

Viewer: read-only access to permitted areas.

6. GRANT DISCOVERY

Create a Grant Discovery page where users can:

- Manually add grants

- Import grants later through integrations

- Search/filter grants by:

  - Funding amount

  - Deadline

  - Business type

  - Nonprofit/for-profit eligibility

  - Industry

  - Location

  - Women-owned

  - Minority-owned

  - Healthcare

  - Housing

  - Workforce development

  - Senior care

  - Dementia care

  - Community impact

Each grant card should show:

- Grant name

- Funder name

- Funding amount

- Deadline

- Eligibility

- Focus area

- Application link

- Status

- Matched company

- Fit score

7. AI GRANT MATCHING

When a grant is added, the system should compare the grant requirements against each company profile and show a match score.

Match labels:

- Strong Fit

- Good Fit

- Possible Fit

- Not Recommended

The match explanation should say why it fits or does not fit.

Example:

“This grant is a strong fit for Pathways of Hope Foundation because it supports housing, vulnerable populations, and community-based care.”

8. AI PROPOSAL GENERATOR

Create an AI Proposal Draft page.

User selects:

- Company

- Grant

- Base proposal/document

- Program focus

The system generates:

- Executive summary

- Statement of need

- Program description

- Budget narrative

- Impact statement

- Founder bio

- Sustainability plan

- Grant-specific answers

Important:

Generated text should be editable before saving.

Nothing should auto-submit without user approval.

9. GRANT PIPELINE TRACKER

Create pipeline stages:

- New

- Reviewing

- Preparing Documents

- Drafting Application

- Ready for Review

- Submitted

- Follow-Up Needed

- Approved

- Rejected

- Archived

Each grant should have:

- Assigned team member

- Deadline

- Notes

- Required documents

- Application link

- Status

- Submission date

- Follow-up date

- Award amount

- Decision notes

10. TASK MANAGEMENT

Users can create tasks connected to a grant.

Task fields:

- Task title

- Assigned to

- Due date

- Priority

- Grant connected

- Company connected

- Status

- Notes

11. DEADLINE ALERTS

Add reminders for:

- Grants due in 30 days

- Grants due in 14 days

- Grants due in 7 days

- Grants due tomorrow

- Grants due today

Alerts should appear inside dashboard.

Prepare for future email/SMS alerts.

12. APPLICATION WORKSPACE

Each grant should have an application workspace with tabs:

- Overview

- Eligibility

- Required documents

- Draft answers

- Budget

- Notes

- Team tasks

- Submission tracking

13. INTEGRATIONS — FUTURE READY

Do not build fake integrations, but structure the app so these can be added later:

- GrantWatch

- Grants.gov

- SAM.gov

- Google Drive

- Dropbox

- Gmail

- Zapier

- Stripe

- Twilio SMS

For now, allow manual grant entry and document upload.

14. ADMIN SETTINGS

Owner/Admin can manage:

- Users

- Roles

- Companies

- Grant categories

- Document permissions

- AI settings

- Subscription settings for future SaaS

15. FUTURE SAAS READINESS

Build the app so it can later support multiple users and subscription tiers.

Possible future tiers:

- Free: basic tracker

- Pro: document vault + AI proposal generator

- Premium: grant discovery + team workflow

- Enterprise: multi-company access + advanced permissions

16. IMPORTANT ERROR-PREVENTION REQUIREMENTS

- Do not create broken buttons.

- Every dashboard card must link to the correct page.

- Every form must save properly.

- Uploads must be connected to the correct company.

- Permissions must be enforced.

- Users should not see documents they do not have access to.

- No fake data should appear unless clearly marked as sample data.

- Make the app mobile responsive.

- Add loading states, empty states, and error messages.

- Add confirmation before deleting documents, companies, or grants.

Build this first as a standalone app. Do not connect it to SynthCore OS yet. Add a future setting called “Connect to SynthCore OS” but leave it disabled for now.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://grantflow-ai-nexus.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/873e43d8-6792-467e-ae45-33fde8e04b8f).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
