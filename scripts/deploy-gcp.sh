#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${GCP_PROJECT_ID:-$(gcloud config get-value project 2>/dev/null)}"
REGION="${GCP_REGION:-asia-south1}"
SERVICE_NAME="${CLOUD_RUN_SERVICE:-meridian}"
BUCKET_NAME="${MERIDIAN_GCS_BUCKET:-${PROJECT_ID}-meridian-data}"
ALLOW_UNAUTH="${ALLOW_UNAUTHENTICATED:-true}"

if [ -z "$PROJECT_ID" ]; then
  echo "ERROR: No GCP project configured. Set GCP_PROJECT_ID or run 'gcloud config set project <ID>'." >&2
  exit 1
fi

echo "==> Deploying Meridian to Google Cloud Run"
echo "    Project : ${PROJECT_ID}"
echo "    Region  : ${REGION}"
echo "    Service : ${SERVICE_NAME}"
echo "    Bucket  : gs://${BUCKET_NAME}"

# 1. Ensure persistent GCS bucket exists (single-region, uniform bucket-level access)
if ! gcloud storage buckets describe "gs://${BUCKET_NAME}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "==> Creating GCS persistence bucket gs://${BUCKET_NAME} in ${REGION}..."
  gcloud storage buckets create "gs://${BUCKET_NAME}" \
    --project="${PROJECT_ID}" \
    --location="${REGION}" \
    --uniform-bucket-level-access
fi

# 2. Grant Vertex AI + GCS access to the default Compute/Cloud Run runtime service account
PROJECT_NUMBER="$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)')"
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

echo "==> Ensuring Vertex AI & Storage IAM roles on ${RUNTIME_SA}..."
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${RUNTIME_SA}" \
  --role="roles/aiplatform.user" \
  --condition=None \
  --quiet >/dev/null

gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --member="serviceAccount:${RUNTIME_SA}" \
  --role="roles/storage.objectAdmin" \
  --quiet >/dev/null

# 3. Deploy to Cloud Run (Gen2, 15-min SSE timeout, CPU always allocated, single instance for shared SSE EventEmitter)
AUTH_FLAG="--allow-unauthenticated"
if [ "${ALLOW_UNAUTH}" != "true" ]; then
  AUTH_FLAG="--no-allow-unauthenticated"
fi

echo "==> Building container and deploying to Cloud Run..."
gcloud run deploy "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --source="." \
  --execution-environment=gen2 \
  --memory=1Gi \
  --cpu=1 \
  --timeout=900 \
  --concurrency=80 \
  --min-instances=0 \
  --max-instances=1 \
  --no-cpu-throttling \
  --add-volume="name=meridian-data,type=cloud-storage,bucket=${BUCKET_NAME}" \
  --add-volume-mount="volume=meridian-data,mount-path=/app/data" \
  --set-env-vars="GOOGLE_GENAI_USE_VERTEXAI=true,GOOGLE_CLOUD_PROJECT=${PROJECT_ID},GOOGLE_CLOUD_LOCATION=global,GEMINI_MODEL=gemini-4-argon,GEMINI_FALLBACK_MODEL=gemini-3-flash-preview,GEMINI_THINKING_LEVEL=MEDIUM,INVESTORS_CONTEXT_PATH=/app/data/investors,MERIDIAN_DATA_DIR=/app/data/meridian-data" \
  "${AUTH_FLAG}" \
  --quiet

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" --project="${PROJECT_ID}" --region="${REGION}" --format='value(status.url)')"
echo ""
echo "==> Meridian is live at: ${SERVICE_URL}"
echo "    Health check: ${SERVICE_URL}/api/health"
