ROOT_DIR := $(patsubst %/,%,$(dir $(abspath $(lastword $(MAKEFILE_LIST)))))
AGY ?= $(HOME)/.local/bin/agy
BUN ?= bun
PORT ?= 4400
INTERVAL ?= 300
PID_FILE := $(ROOT_DIR)/.agy-hub.pid
LOG_FILE := $(ROOT_DIR)/.agy-hub.log
ACCOUNT_DIR := $(ROOT_DIR)/agy-accounts

# Capture positional subcommands/args for selected targets
SUBCMD_TARGETS := save active delete quota
FIRST_GOAL := $(firstword $(MAKECMDGOALS))
IS_SUBCMD := $(filter $(FIRST_GOAL),$(SUBCMD_TARGETS))
ifneq ($(IS_SUBCMD),)
  EXTRA_ARGS := $(wordlist 2,$(words $(MAKECMDGOALS)),$(MAKECMDGOALS))
  $(foreach a,$(EXTRA_ARGS),$(eval $(a):;@:))
endif

.DEFAULT_GOAL := help
.PHONY: help start stop restart status logs \
	list save active deactive delete quota check account

ifeq ($(IS_SUBCMD),)

help:
	@echo "Usage: gmake <command> [args]"
	@echo ""
	@echo "Hub:"
	@echo "  start [PORT=4400]          Start agy --hub in background (nohup)"
	@echo "  stop [PORT=4400]           Stop background agy --hub"
	@echo "  restart [PORT=4400]        Restart agy --hub"
	@echo "  status [PORT=4400]         Show running status & URL"
	@echo "  logs                       Show agy --hub log"
	@echo ""
	@echo "Account (agy-accounts):"
	@echo "  list                       List saved accounts"
	@echo "  save [alias]               Save current agy CLI credentials"
	@echo "  active [alias]             Switch active account (interactive if omitted)"
	@echo "  deactive                   Deactivate current account"
	@echo "  delete [alias]             Delete a saved account"
	@echo "  quota [INTERVAL=300]       Watch current account quota in foreground (default 5min)"
	@echo "  quota -- --select          Interactively select account (or: gmake quota select)"
	@echo "  quota all                  Query all saved accounts once"
	@echo "  quota <alias>              Query a specific account once"
	@echo "  check                      Run agy-accounts typecheck & tests"
	@echo "  account ARGS='...'         Pass raw args to agy-accounts CLI"
	@echo "  help                       Show this help"

start:
	@if [ -f "$(PID_FILE)" ] && kill -0 "$$(cat $(PID_FILE))" 2>/dev/null; then \
		echo "agy --hub already running (PID $$(cat $(PID_FILE)), port $(PORT))"; \
		grep -m1 'http://localhost:' "$(LOG_FILE)" 2>/dev/null || true; \
	else \
		nohup "$(AGY)" --hub --hub-port "$(PORT)" </dev/null >"$(LOG_FILE)" 2>&1 & \
		echo $$! > "$(PID_FILE)"; \
		echo "Started agy --hub (PID $$(cat $(PID_FILE)), port $(PORT), log $(LOG_FILE))"; \
		for i in 1 2 3 4 5 6; do \
			url=$$(grep -m1 'http://localhost:' "$(LOG_FILE)" 2>/dev/null || true); \
			if [ -n "$$url" ]; then echo "$$url"; break; fi; \
			sleep 0.5; \
		done; \
	fi

stop:
	@if [ -f "$(PID_FILE)" ]; then \
		pid=$$(cat "$(PID_FILE)"); \
		kill "$$pid" 2>/dev/null && echo "Stopped agy --hub (PID $$pid)" || echo "Process $$pid not running"; \
		rm -f "$(PID_FILE)"; \
	else \
		pkill -f "agy --hub --hub-port $(PORT)" 2>/dev/null && echo "Stopped agy --hub on port $(PORT)" || echo "agy --hub is not running"; \
	fi

restart: stop start

status:
	@if [ -f "$(PID_FILE)" ] && kill -0 "$$(cat $(PID_FILE))" 2>/dev/null; then \
		echo "Running (PID $$(cat $(PID_FILE)), port $(PORT))"; \
		grep -m1 'http://localhost:' "$(LOG_FILE)" 2>/dev/null || true; \
	else \
		echo "Stopped"; \
	fi

logs:
	@cat "$(LOG_FILE)" 2>/dev/null || echo "No log file yet"

account:
	@cd "$(ACCOUNT_DIR)" && "$(BUN)" run cli $(ARGS)

list:
	@cd "$(ACCOUNT_DIR)" && "$(BUN)" run cli list

deactive:
	@cd "$(ACCOUNT_DIR)" && "$(BUN)" run cli deactive

check:
	@cd "$(ACCOUNT_DIR)" && "$(BUN)" run check

endif

save:
	@cd "$(ACCOUNT_DIR)" && "$(BUN)" run cli save $(or $(EXTRA_ARGS),$(ALIAS))

active:
	@cd "$(ACCOUNT_DIR)" && "$(BUN)" run cli active $(or $(EXTRA_ARGS),$(ALIAS))

delete:
	@cd "$(ACCOUNT_DIR)" && "$(BUN)" run cli delete $(or $(EXTRA_ARGS),$(ALIAS))

quota:
	@arg="$(strip $(or $(EXTRA_ARGS),$(ALIAS),$(ARGS)))"; \
	case "$$arg" in \
		"") \
			trap 'exit 0' INT TERM; \
			while true; do \
				echo "=== AGY Quota (current) · $$(date '+%Y-%m-%d %H:%M:%S') · every $(INTERVAL)s (Ctrl-C to exit) ==="; \
				(cd "$(ACCOUNT_DIR)" && "$(BUN)" run cli quota --current) || true; \
				echo ""; \
				sleep "$(INTERVAL)"; \
			done ;; \
		select|--select|-s) cd "$(ACCOUNT_DIR)" && "$(BUN)" run cli quota --select ;; \
		all|--all) cd "$(ACCOUNT_DIR)" && "$(BUN)" run cli quota ;; \
		*) cd "$(ACCOUNT_DIR)" && "$(BUN)" run cli quota $$arg ;; \
	esac
