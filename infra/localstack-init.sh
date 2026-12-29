#!/bin/sh
set -eu

BUCKET="${S3_BUCKET:-shopgrade-media}"
REGION="${AWS_DEFAULT_REGION:-us-east-1}"

awslocal s3 mb "s3://${BUCKET}" --region "${REGION}" >/dev/null 2>&1 || true

cat > /tmp/shopgrade-cors.json <<'EOF'
{
  "CORSRules": [
    {
      "AllowedOrigins": ["http://localhost:3000", "http://127.0.0.1:3000"],
      "AllowedMethods": ["PUT", "GET", "HEAD"],
      "AllowedHeaders": ["*"],
      "ExposeHeaders": ["ETag"],
      "MaxAgeSeconds": 3000
    }
  ]
}
EOF

cat > /tmp/shopgrade-public-read.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "PublicReadForStorefrontMedia",
      "Effect": "Allow",
      "Principal": "*",
      "Action": ["s3:GetObject"],
      "Resource": ["arn:aws:s3:::${BUCKET}/*"]
    }
  ]
}
EOF

awslocal s3api put-bucket-cors \
  --bucket "${BUCKET}" \
  --cors-configuration file:///tmp/shopgrade-cors.json

awslocal s3api put-bucket-policy \
  --bucket "${BUCKET}" \
  --policy file:///tmp/shopgrade-public-read.json

echo "shopGrade media bucket ${BUCKET} is ready."
