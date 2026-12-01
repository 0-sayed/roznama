CREATE TABLE "events" (
	"id" text PRIMARY KEY NOT NULL,
	"source_item_id" uuid NOT NULL,
	"type" text NOT NULL,
	"event_date" date NOT NULL,
	"schedule_version" integer NOT NULL,
	"schedulable" boolean NOT NULL,
	CONSTRAINT "events_identity_key" UNIQUE("source_item_id","type"),
	CONSTRAINT "events_type_check" CHECK ("events"."type" in ('publication', 'effective', 'consultation_open', 'consultation_close')),
	CONSTRAINT "events_version_check" CHECK ("events"."schedule_version" > 0)
);
--> statement-breakpoint
CREATE TABLE "source_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"event_id" text,
	"kind" text NOT NULL,
	"fact_key" text NOT NULL,
	"old_date" date,
	"new_date" date,
	"old_state" text,
	"new_state" text,
	"version" integer,
	"observed_at" timestamp with time zone NOT NULL,
	"silent" boolean NOT NULL,
	"immediate_eligible" boolean NOT NULL,
	CONSTRAINT "source_changes_fact_key" UNIQUE("run_id","item_id","fact_key"),
	CONSTRAINT "source_changes_version_check" CHECK ("source_changes"."version" is null or "source_changes"."version" > 0),
	CONSTRAINT "source_changes_silence_check" CHECK (not ("source_changes"."silent" and "source_changes"."immediate_eligible"))
);
--> statement-breakpoint
CREATE TABLE "source_fetch_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" text NOT NULL,
	"mode" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"queued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "source_fetch_requests_mode_check" CHECK ("source_fetch_requests"."mode" in ('normal', 'silent')),
	CONSTRAINT "source_fetch_requests_state_check" CHECK ("source_fetch_requests"."state" in ('pending', 'claimed', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "source_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" text NOT NULL,
	"external_id" text NOT NULL,
	"title" text NOT NULL,
	"official_url" text NOT NULL,
	"taxonomy_id" text,
	"entity" text,
	"evidence" jsonb NOT NULL,
	"last_observed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "source_items_identity_key" UNIQUE("source_id","external_id")
);
--> statement-breakpoint
CREATE TABLE "source_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" text NOT NULL,
	"request_id" uuid,
	"run_key" text NOT NULL,
	"attempt" integer NOT NULL,
	"scheduled_slot" timestamp with time zone,
	"trigger" text NOT NULL,
	"mode" text NOT NULL,
	"outcome" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"counts" jsonb DEFAULT '{"items":0,"events":0,"changes":0}'::jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"issue" text,
	CONSTRAINT "source_runs_attempt_key" UNIQUE("source_id","run_key","attempt"),
	CONSTRAINT "source_runs_attempt_check" CHECK ("source_runs"."attempt" > 0),
	CONSTRAINT "source_runs_trigger_check" CHECK ("source_runs"."trigger" in ('scheduled', 'manual', 'backfill')),
	CONSTRAINT "source_runs_mode_check" CHECK ("source_runs"."mode" in ('normal', 'silent')),
	CONSTRAINT "source_runs_outcome_check" CHECK ("source_runs"."outcome" in ('running', 'succeeded', 'incomplete', 'failed', 'interrupted'))
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" text PRIMARY KEY NOT NULL,
	"last_success_at" timestamp with time zone,
	"last_attempt_at" timestamp with time zone,
	"blocked_until" timestamp with time zone,
	"coverage" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "sources_id_check" CHECK ("sources"."id" in ('uqn', 'istitlaa'))
);
--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_source_item_id_source_items_id_fk" FOREIGN KEY ("source_item_id") REFERENCES "public"."source_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_changes" ADD CONSTRAINT "source_changes_run_id_source_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."source_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_changes" ADD CONSTRAINT "source_changes_item_id_source_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."source_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_fetch_requests" ADD CONSTRAINT "source_fetch_requests_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_items" ADD CONSTRAINT "source_items_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_runs" ADD CONSTRAINT "source_runs_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_runs" ADD CONSTRAINT "source_runs_request_id_source_fetch_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."source_fetch_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_date_idx" ON "events" USING btree ("event_date");--> statement-breakpoint
CREATE INDEX "source_changes_event_idx" ON "source_changes" USING btree ("event_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "source_fetch_requests_active_key" ON "source_fetch_requests" USING btree ("source_id") WHERE "source_fetch_requests"."state" in ('pending', 'claimed');--> statement-breakpoint
CREATE INDEX "source_fetch_requests_queue_idx" ON "source_fetch_requests" USING btree ("source_id","state","queued_at");--> statement-breakpoint
CREATE INDEX "source_items_observation_idx" ON "source_items" USING btree ("source_id","last_observed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "source_runs_success_key" ON "source_runs" USING btree ("source_id","run_key") WHERE "source_runs"."outcome" = 'succeeded';--> statement-breakpoint
CREATE UNIQUE INDEX "source_runs_slot_key" ON "source_runs" USING btree ("source_id","scheduled_slot") WHERE "source_runs"."outcome" = 'succeeded' and "source_runs"."scheduled_slot" is not null;--> statement-breakpoint
CREATE INDEX "source_runs_recent_idx" ON "source_runs" USING btree ("source_id","started_at");--> statement-breakpoint
INSERT INTO "sources" ("id") VALUES ('uqn'), ('istitlaa');
