# Kubernetes Deployment — Inference Logger

## Prerequisites
- kubectl configured against your cluster
- Docker installed locally
- One of: **minikube**, **k3s**, **kubeadm**, or **kind**

---

## One-command deploy

```bash
# 1. Add your API keys first (base64-encode them)
echo -n "your-gemini-key" | base64

# 2. Paste the result into k8s/secrets.yaml, then:
bash k8s/deploy.sh
```

---

## Step-by-step (manual)

### Step 1 — Build images
```bash
docker build -t hardik-backend:latest   ./backend
docker build -t hardik-ingestion:latest ./ingestion
docker build -t hardik-frontend:latest  -f Dockerfile.frontend .
```

### Step 2 — Load images into your cluster

**minikube**
```bash
minikube image load hardik-backend:latest
minikube image load hardik-ingestion:latest
minikube image load hardik-frontend:latest
```

**k3s**
```bash
docker save hardik-backend:latest   | sudo k3s ctr images import -
docker save hardik-ingestion:latest | sudo k3s ctr images import -
docker save hardik-frontend:latest  | sudo k3s ctr images import -
```

**kind**
```bash
kind load docker-image hardik-backend:latest
kind load docker-image hardik-ingestion:latest
kind load docker-image hardik-frontend:latest
```

### Step 3 — Set API keys
```bash
# base64-encode your key
echo -n "sk-your-key-here" | base64

# edit k8s/secrets.yaml, paste encoded value, then:
kubectl apply -f k8s/secrets.yaml
```

### Step 4 — Apply all manifests
```bash
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/pvc.yaml
kubectl apply -f k8s/ingestion/
kubectl apply -f k8s/backend/
kubectl apply -f k8s/frontend/
kubectl apply -f k8s/ingress.yaml
```

### Step 5 — Verify
```bash
kubectl get pods -n inference-logger
kubectl get svc   -n inference-logger
kubectl get ingress -n inference-logger
```

### Step 6 — Access the app

**minikube**
```bash
minikube tunnel        # run in separate terminal
# then open http://inference.local
# or: kubectl port-forward svc/frontend 8080:80 -n inference-logger
```

**k3s / kubeadm**
```bash
# Add to /etc/hosts:  <node-IP>  inference.local
# then open http://inference.local
```

**Quick port-forward (no ingress needed)**
```bash
kubectl port-forward svc/frontend  5173:80   -n inference-logger &
kubectl port-forward svc/backend   8000:8000 -n inference-logger &
kubectl port-forward svc/ingestion 8001:8001 -n inference-logger &
# open http://localhost:5173
```

---

## Architecture in k8s

```
[Browser]
    │
    ▼
[Ingress nginx]
    ├─ /api/*   ──▶ backend  (ClusterIP :8000)
    ├─ /logs    ──▶ ingestion (ClusterIP :8001)
    └─ /*       ──▶ frontend (ClusterIP :80)

[backend] ──▶ [ingestion]   (internal DNS: http://ingestion:8001)

[PVC: backend-data]    mounted at /data  (SQLite)
[PVC: ingestion-data]  mounted at /data  (SQLite)
[Secret: llm-api-keys] injected as env vars into backend
```

---

## Teardown
```bash
kubectl delete namespace inference-logger
# This deletes everything including PVCs (data will be lost)
```
