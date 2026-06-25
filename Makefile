# SiteChat — dev shortcuts.
.DEFAULT_GOAL := help
COMPOSE := docker compose
PROD := docker compose -f docker-compose.prod.yml

.PHONY: help up down migrate test logs build deploy prod-down prod-logs prod-ps

help: ## List available targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  %-10s %s\n", $$1, $$2}'

up: ## Build and start the full stack
	$(COMPOSE) up --build

down: ## Stop the stack and remove containers
	$(COMPOSE) down

build: ## Build all images
	$(COMPOSE) build

migrate: ## Apply Django migrations inside the api container
	$(COMPOSE) run --rm api python manage.py migrate

test: ## Run the api test suite
	$(COMPOSE) run --rm api python manage.py test

logs: ## Tail logs for all services
	$(COMPOSE) logs -f

# --- Production (Hetzner /opt; reads .env, runs GHCR images) ---------------
deploy: ## Pull GHCR images and (re)start the prod stack detached
	$(PROD) pull
	$(PROD) up -d

prod-down: ## Stop the prod stack
	$(PROD) down

prod-logs: ## Tail prod logs
	$(PROD) logs -f

prod-ps: ## Show prod service status
	$(PROD) ps
