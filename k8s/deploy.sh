#!/bin/bash
# ═══════════════════════════════════════════════════════════════
#  Inference Logger — Self-hosted Kubernetes Deploy Script
#  Works with: minikube, k3s, kubeadm, kind
# ═══════════════════════════════════════════════════════════════
set -e
NAMESPACE="inference-logger"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

echo "▶ Building Docker images..."
docker build -t hardik-backend:latest   "$ROOT_DIR/backend"
docker build -t hardik-ingestion:latest "$ROOT_DIR/ingestion"
docker build -t hardik-frontend:latest  -f "$ROOT_DIR/Dockerfile.frontend" "$ROOT_DIR"

# If using minikube — load images into cluster
if command -v minikube &>/dev/null && minikube status | grep -q "Running"; then
  echo "▶ Loading images into minikube..."
  minikube image load hardik-backend:latest
  minikube image load hardik-ingestion:latest
  minikube image load hardik-frontend:latest
fi

# If using k3s — import images
if command -v k3s &>/dev/null; then
  echo "▶ Importing images into k3s..."
  docker save hardik-backend:latest   | sudo k3s ctr images import -
  docker save hardik-ingestion:latest | sudo k3s ctr images import -
  docker save hardik-frontend:latest  | sudo k3s ctr images import -
fi

echo "▶ Applying manifests..."
kubectl apply -f "$SCRIPT_DIR/namespace.yaml"
kubectl apply -f "$SCRIPT_DIR/secrets.yaml"
kubectl apply -f "$SCRIPT_DIR/pvc.yaml"
kubectl apply -f "$SCRIPT_DIR/ingestion/deployment.yaml"
kubectl apply -f "$SCRIPT_DIR/ingestion/service.yaml"
kubectl apply -f "$SCRIPT_DIR/backend/deployment.yaml"
kubectl apply -f "$SCRIPT_DIR/backend/service.yaml"
kubectl apply -f "$SCRIPT_DIR/frontend/deployment.yaml"
kubectl apply -f "$SCRIPT_DIR/frontend/service.yaml"
kubectl apply -f "$SCRIPT_DIR/ingress.yaml"

echo "▶ Waiting for pods to be ready..."
kubectl rollout status deployment/ingestion -n $NAMESPACE
kubectl rollout status deployment/backend   -n $NAMESPACE
kubectl rollout status deployment/frontend  -n $NAMESPACE

echo ""
echo "✅ Deployed! Pods running:"
kubectl get pods -n $NAMESPACE
echo ""
echo "Services:"
kubectl get svc -n $NAMESPACE
echo ""
echo "Ingress:"
kubectl get ingress -n $NAMESPACE
