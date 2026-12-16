# Organization commit email

One shared reusable workflow lives in `chrismuha/.github`. Each active, non-fork
repository has a small `Commit email` trigger. It watches branch and tag pushes,
with no branch filter, and has a manual test button. It never checks out or
executes repository contents. Messages contain commit authors, messages, links,
ref, actor, the comparison URL, and Added/New, Modified, and Deleted file lists
for each commit. Renames show both names under Modified. File metadata is fetched
with the caller repository’s read-only token; no checkout is needed. API failures
leave an explicit note and retain commit messages and links. GitHub caps commit
file lists at 3,000 entries. Gmail uses verified TLS on port 465.

## Activation

GitHub Free does not expose organization secrets to private repositories.
Configure repository secrets and variables together using `configure-gmail.py`.
It asks once for a Gmail app password, sends it to GitHub over the authenticated
CLI using stdin, and does not save or print it. It never uses a normal Gmail
password. Existing Gmail app passwords with the same secret name are replaced.

1. Enable Google account two-step verification if needed.
2. Create an app password at https://myaccount.google.com/apppasswords.
3. In a local terminal run `python3 configure-gmail.py --address you@gmail.com` from this folder.
4. Manually dispatch **Commit email** in one repo and confirm the email arrives.

Triggers remain disabled until `COMMIT_EMAIL_ENABLED=true` is set in each repo.
The script sets `GMAIL_APP_PASSWORD`, `COMMIT_EMAIL_FROM`, `COMMIT_EMAIL_TO`, and
then enables each repo. New repos need the caller workflow and setup script run.
To pause one repo set its `COMMIT_EMAIL_ENABLED` variable to `false`.

## GitHub limitations

Pushes made using a workflow's built-in GITHUB_TOKEN do not trigger another push
workflow. Commits with GitHub's skip-CI directives also skip push workflows.
Dependabot-authored pushes are skipped because Actions mail credentials are not
available to those runs; its ordinary PR notifications remain separate. Normal
human pushes and merges into main are covered. Delivery starts after activation;
there is no backfill. SMTP acceptance does not prove inbox delivery. Don't retry
an accepted message automatically: that could send duplicate notifications.

## Validation

Run `python3 -m unittest discover -s . -p 'test_*.py'`.
Tests mock SMTP and do not send email. A live delivery test is still required
once credentials are configured.

Transport disconnects before message submission are retried at most three times, with 15/30 second delays and challenge/response authentication on retries. The final attempt uses Gmail’s alternate port 587 with certificate-verified STARTTLS; authentication never occurs before TLS succeeds. Rejected credentials fail immediately. Message submission is never retried because delivery may already have occurred. Persistent login disconnects require checking Google account security/SMTP access; retries cannot repair revoked credentials. CQ and depend only manage their own YAML files and do not replace this reusable sender.

## Email readability

Notifications include an HTML version with 22px body text, a 34px main heading,
28px commit headings, and 25px Added / New, Modified, and Deleted section headings.
Filenames are bold, long paths wrap, and links describe their destination. Dark
text on a white background keeps strong contrast. The layout uses one column and
real headings and lists for screen readers, with inline styles for email clients.
A plain-text alternative preserves the same details for clients without HTML.
Commit messages, names, and paths are escaped before rendering as HTML.

## Repository alerts

The private Dev Tools workflow on main calls the shared alert sender with a
batch of repository names, event types and numeric references. The sender
uses the caller's existing Gmail settings. It constructs GitHub links from
validated fields and never checks out a pull request. Preview mode validates
the settings and message without contacting Gmail.

After editing the sender, regenerate the workflow with
`python3 scripts/make_attention_workflow.py` and run
`python3 -m unittest discover -s scripts`. Update the pinned caller reference
after publishing a new revision.
