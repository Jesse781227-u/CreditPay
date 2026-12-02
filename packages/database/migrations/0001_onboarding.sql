CREATE TABLE "onboarding_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"full_name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text NOT NULL,
	"residential_address" text NOT NULL,
	"consent_version" text NOT NULL,
	"consent_accepted_at" timestamp with time zone NOT NULL,
	"ip" text,
	"identity_attempts" integer DEFAULT 0 NOT NULL,
	"identity_provider" text,
	"bvn_reference" text,
	"nin_reference" text,
	"identity_verified_at" timestamp with time zone,
	"otp_hash" text,
	"otp_expires_at" timestamp with time zone,
	"otp_sent_at" timestamp with time zone,
	"otp_sends" integer DEFAULT 0 NOT NULL,
	"otp_attempts" integer DEFAULT 0 NOT NULL,
	"phone_verified_at" timestamp with time zone,
	"login_id" text,
	"completed_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "onboarding_applications_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "onboarding_applications_login_id_unique" UNIQUE("login_id")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "login_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pin_hash" text;--> statement-breakpoint
CREATE INDEX "onboarding_applications_phone_idx" ON "onboarding_applications" USING btree ("phone","created_at");--> statement-breakpoint
CREATE INDEX "onboarding_applications_expires_idx" ON "onboarding_applications" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_login_id_unique" UNIQUE("login_id");