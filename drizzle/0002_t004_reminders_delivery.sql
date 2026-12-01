CREATE TABLE "change_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"channel" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"claim_token" uuid,
	"claim_expires_at" timestamp with time zone,
	"batch_id" uuid NOT NULL,
	"source_change_ids" uuid[] NOT NULL,
	"event_id" text NOT NULL,
	"target" jsonb,
	CONSTRAINT "change_deliveries_dedup" UNIQUE("batch_id","user_id"),
	CONSTRAINT "change_deliveries_state_check" CHECK ("change_deliveries"."state" in ('pending', 'claimed', 'accepted', 'superseded', 'expired', 'failed', 'unknown')),
	CONSTRAINT "change_deliveries_channel_check" CHECK ("change_deliveries"."channel" in ('email', 'push')),
	CONSTRAINT "change_deliveries_claim_check" CHECK (("change_deliveries"."state" = 'claimed' and "change_deliveries"."claim_token" is not null and "change_deliveries"."claim_expires_at" is not null) or ("change_deliveries"."state" <> 'claimed' and "change_deliveries"."claim_token" is null and "change_deliveries"."claim_expires_at" is null)),
	CONSTRAINT "change_deliveries_expiry_check" CHECK ("change_deliveries"."expires_at" > "change_deliveries"."due_at")
);
--> statement-breakpoint
CREATE TABLE "delivery_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"reminder_id" uuid,
	"change_id" uuid,
	"test_request_id" uuid,
	"subscription_id" uuid,
	"generation" integer,
	"ordinal" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"retry_after_at" timestamp with time zone,
	"state" text DEFAULT 'started' NOT NULL,
	"code" text,
	"target" jsonb NOT NULL,
	CONSTRAINT "delivery_attempt_test_dedup" UNIQUE("user_id","test_request_id"),
	CONSTRAINT "delivery_attempt_parent_check" CHECK (num_nonnulls("delivery_attempts"."reminder_id", "delivery_attempts"."change_id", "delivery_attempts"."test_request_id") = 1),
	CONSTRAINT "delivery_attempt_ordinal_check" CHECK ("delivery_attempts"."ordinal" > 0 and (("delivery_attempts"."subscription_id" is null and "delivery_attempts"."generation" is null) or ("delivery_attempts"."subscription_id" is not null and "delivery_attempts"."generation" is not null and "delivery_attempts"."generation" > 0))),
	CONSTRAINT "delivery_attempt_state_check" CHECK ("delivery_attempts"."state" in ('started', 'accepted', 'retryable', 'rejected', 'retired', 'unknown') and (("delivery_attempts"."state" = 'started') = ("delivery_attempts"."completed_at" is null)))
);
--> statement-breakpoint
CREATE TABLE "dispatch_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"baseline_completed_at" timestamp with time zone,
	"outcome" text DEFAULT 'running' NOT NULL,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "dispatch_runs_outcome_check" CHECK ("dispatch_runs"."outcome" in ('running', 'succeeded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"expires_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"seen_at" timestamp with time zone NOT NULL,
	"generation" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint"),
	CONSTRAINT "push_subscriptions_generation_check" CHECK ("push_subscriptions"."generation" > 0)
);
--> statement-breakpoint
CREATE TABLE "reminder_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"channel" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"claim_token" uuid,
	"claim_expires_at" timestamp with time zone,
	"event_id" text NOT NULL,
	"schedule_version" integer NOT NULL,
	"lead_days" integer NOT NULL,
	"target_day" date NOT NULL,
	CONSTRAINT "reminder_deliveries_dedup" UNIQUE("event_id","schedule_version","lead_days","user_id","channel"),
	CONSTRAINT "reminder_deliveries_state_check" CHECK ("reminder_deliveries"."state" in ('pending', 'claimed', 'accepted', 'superseded', 'expired', 'failed', 'unknown')),
	CONSTRAINT "reminder_deliveries_channel_check" CHECK ("reminder_deliveries"."channel" in ('email', 'push')),
	CONSTRAINT "reminder_deliveries_claim_check" CHECK (("reminder_deliveries"."state" = 'claimed' and "reminder_deliveries"."claim_token" is not null and "reminder_deliveries"."claim_expires_at" is not null) or ("reminder_deliveries"."state" <> 'claimed' and "reminder_deliveries"."claim_token" is null and "reminder_deliveries"."claim_expires_at" is null)),
	CONSTRAINT "reminder_deliveries_expiry_check" CHECK ("reminder_deliveries"."expires_at" > "reminder_deliveries"."due_at"),
	CONSTRAINT "reminder_deliveries_schedule_check" CHECK ("reminder_deliveries"."schedule_version" > 0 and "reminder_deliveries"."lead_days" in (1, 3, 7, 14, 30))
);
--> statement-breakpoint
CREATE TABLE "reminder_fetch_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"sealed_at" timestamp with time zone,
	"planned_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "source_runs" ADD COLUMN "reminder_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "change_deliveries" ADD CONSTRAINT "change_deliveries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_deliveries" ADD CONSTRAINT "change_deliveries_batch_id_reminder_fetch_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."reminder_fetch_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_reminder_id_reminder_deliveries_id_fk" FOREIGN KEY ("reminder_id") REFERENCES "public"."reminder_deliveries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_change_id_change_deliveries_id_fk" FOREIGN KEY ("change_id") REFERENCES "public"."change_deliveries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_subscription_id_push_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."push_subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_deliveries" ADD CONSTRAINT "reminder_deliveries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "change_deliveries_user_idx" ON "change_deliveries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "change_deliveries_due_idx" ON "change_deliveries" USING btree ("next_attempt_at") WHERE "change_deliveries"."state" = 'pending';--> statement-breakpoint
CREATE INDEX "change_deliveries_claim_idx" ON "change_deliveries" USING btree ("claim_expires_at") WHERE "change_deliveries"."state" = 'claimed';--> statement-breakpoint
CREATE INDEX "delivery_attempt_reminder_idx" ON "delivery_attempts" USING btree ("reminder_id");--> statement-breakpoint
CREATE INDEX "delivery_attempt_change_idx" ON "delivery_attempts" USING btree ("change_id");--> statement-breakpoint
CREATE INDEX "delivery_attempt_foreground_idx" ON "delivery_attempts" USING btree ("user_id","subscription_id","generation","completed_at","id");--> statement-breakpoint
CREATE INDEX "dispatch_runs_completed_idx" ON "dispatch_runs" USING btree ("completed_at");--> statement-breakpoint
CREATE INDEX "push_subscriptions_owner_idx" ON "push_subscriptions" USING btree ("user_id","active");--> statement-breakpoint
CREATE INDEX "reminder_deliveries_user_idx" ON "reminder_deliveries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "reminder_deliveries_due_idx" ON "reminder_deliveries" USING btree ("next_attempt_at") WHERE "reminder_deliveries"."state" = 'pending';--> statement-breakpoint
CREATE INDEX "reminder_deliveries_claim_idx" ON "reminder_deliveries" USING btree ("claim_expires_at") WHERE "reminder_deliveries"."state" = 'claimed';--> statement-breakpoint
CREATE INDEX "reminder_batches_unplanned_idx" ON "reminder_fetch_batches" USING btree ("started_at") WHERE "reminder_fetch_batches"."planned_at" is null;--> statement-breakpoint
CREATE INDEX "source_runs_reminder_batch_idx" ON "source_runs" USING btree ("reminder_batch_id");--> statement-breakpoint
ALTER TABLE "source_runs" ADD CONSTRAINT "source_runs_reminder_batch_id_reminder_fetch_batches_id_fk" FOREIGN KEY ("reminder_batch_id") REFERENCES "public"."reminder_fetch_batches"("id") ON DELETE no action ON UPDATE no action;
