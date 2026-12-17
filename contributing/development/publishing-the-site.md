# Publishing the site

- Each run of `.github/workflows/docs.yml` on `main` publishes the site from `main`, so run `gh workflow run docs.yml` to repair or redeploy it.
- Test a change of the workflow with `gh workflow run docs.yml --ref <branch>`, which builds the site of that branch without deploying it.
