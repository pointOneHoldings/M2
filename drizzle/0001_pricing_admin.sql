ALTER TABLE "rate_cards" ADD COLUMN "placeholder" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sheet_rates" ADD COLUMN "max_bend_angle_deg" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "sheet_rates" ADD COLUMN "max_bend_radius_in" numeric(9, 4);--> statement-breakpoint
ALTER TABLE "custom_quote_requests" ADD COLUMN "reply" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "sheet_rates" ADD CONSTRAINT "sheet_rates_bend_limits" CHECK ("sheet_rates"."bend_each" is null or num_nulls("sheet_rates"."max_bend_length_in", "sheet_rates"."max_bend_angle_deg", "sheet_rates"."max_bend_radius_in") = 0);