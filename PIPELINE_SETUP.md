# AWS CodePipeline Deployment

This repository deploys the React frontend to S3/CloudFront and the Python API to AWS Lambda.

## Deploy

```powershell
git add .
git commit -m "Deploy EHR"
git push aws main
```

Then open AWS Console → CodePipeline → `seemab-ehr-pipeline` and watch the stages:

1. Source
2. Build
3. Deploy

## Verify

```powershell
aws codepipeline get-pipeline-state `
  --profile seemab `
  --region us-east-1 `
  --name seemab-ehr-pipeline

aws lambda get-function `
  --profile seemab `
  --region us-east-1 `
  --function-name seemab-api `
  --query "Configuration.{State:State,LastModified:LastModified,Runtime:Runtime,Version:Version}"

aws cloudfront get-invalidation `
  --profile seemab `
  --distribution-id E2ZUOQHJY83K63 `
  --id INVALIDATION_ID
```

Open:

- Frontend: https://d3btt9df5l1dci.cloudfront.net
- API: https://ibvaplb3r3.execute-api.us-east-1.amazonaws.com/prod
- Swagger: https://d3btt9df5l1dci.cloudfront.net/api-docs/

## AWS resources

- CodeCommit repository: `seemab-ehr`
- Pipeline: `seemab-ehr-pipeline`
- Build project: `seemab-ehr-build`
- Deploy project: `seemab-ehr-deploy`
- Lambda: `seemab-api`
- S3: `seemab-ehr-frontend-974086409093`
- CloudFront: `E2ZUOQHJY83K63`
