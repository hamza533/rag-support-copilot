# Standard commands for humans and every AI tool. See AGENTS.md.
# Python runs through uv; Node through npm (widget/ and admin/). Docker Compose runs the stack.

COMPOSE ?= docker compose
UV ?= uv
TEST_DATABASE_URL ?= postgresql+asyncpg://rag:rag@localhost:5433/rag_test

.PHONY: setup dev down test test-unit lint format typecheck check eval seed seed-reset \
        create-admin widget widget-size migrate e2e bicep logs

setup:            ## install all dependencies (Python, widget, admin UI)
	$(UV) sync --frozen
	cd widget && npm ci
	cd admin && npm ci

dev:              ## start everything (API + worker + admin UI + Postgres)
	$(COMPOSE) up --build

down:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f api

migrate:          ## apply database migrations
	$(COMPOSE) exec api alembic upgrade head

test:             ## unit + integration tests (starts a throwaway Postgres on :5433)
	$(COMPOSE) up -d db-test
	DATABASE_URL=$(TEST_DATABASE_URL) LLM_PROVIDER=fake $(UV) run pytest -q
	cd widget && npm test

test-unit:        ## tests that need no database
	LLM_PROVIDER=fake $(UV) run pytest -q -m "not integration"

lint:             ## ruff, mypy, eslint, tsc
	$(UV) run ruff check .
	$(UV) run ruff format --check .
	$(UV) run mypy
	cd widget && npm run typecheck
	cd admin && npm run lint && npm run typecheck

format:
	$(UV) run ruff format .
	$(UV) run ruff check --fix .

check: lint test  ## must pass before every commit

widget:           ## build widget.js into app/static/
	cd widget && npm run build

widget-size:      ## fail if widget.js is over 30 KB gzipped
	cd widget && npm run build && npm run size

seed:             ## load the demo corpus (FastAPI docs) through the job queue
	$(COMPOSE) exec api python -m app.cli seed

seed-reset:       ## rebuild the demo corpus from scratch (also used on Neon)
	$(COMPOSE) exec api python -m app.cli seed --reset

create-admin:     ## create the first admin: make create-admin EMAIL=you@example.com
	$(COMPOSE) exec api python -m app.cli create-admin --email $(EMAIL) --role admin

eval:             ## run the three-setup evaluation; writes eval/results.{md,json}
	$(COMPOSE) exec api python -m app.cli seed --include-injection
	$(COMPOSE) exec -e EVAL_LLM_KEY api python -m eval.run

e2e:              ## Playwright end-to-end test against the compose stack (fake LLM)
	cd admin && npx playwright test

bicep:            ## compile + lint the Azure production profile
	az bicep build --file deploy/azure/main.bicep --stdout > /dev/null
	az bicep lint --file deploy/azure/main.bicep
