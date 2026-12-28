CREATE TYPE "public"."user_role" AS ENUM('customer', 'admin');--> statement-breakpoint
CREATE TYPE "public"."service_kind" AS ENUM('service', 'finish');--> statement-breakpoint
CREATE TYPE "public"."tube_profile" AS ENUM('round', 'square', 'rect');--> statement-breakpoint
CREATE TYPE "public"."cad_format" AS ENUM('dxf', 'step');--> statement-breakpoint
CREATE TYPE "public"."file_purpose" AS ENUM('cad', 'preview_glb', 'preview_svg');--> statement-breakpoint
CREATE TYPE "public"."part_status" AS ENUM('uploading', 'analyzing', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."cart_status" AS ENUM('active', 'saved');--> statement-breakpoint
CREATE TYPE "public"."custom_quote_status" AS ENUM('new', 'in_review', 'answered', 'declined');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('pending_payment', 'in_review', 'paid', 'in_production', 'shipped', 'delivered', 'cancelled', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."quote_source" AS ENUM('instant', 'custom');--> statement-breakpoint
CREATE SEQUENCE "public"."order_numbers" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1001 CACHE 1;--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"is_anonymous" boolean DEFAULT false NOT NULL,
	"role" "user_role" DEFAULT 'customer' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "materials" (
	"id" text PRIMARY KEY NOT NULL,
	"category" text NOT NULL,
	"name" text NOT NULL,
	"grade" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"density_lb_per_cu_in" numeric(7, 5) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"active_from" timestamp with time zone,
	"margin" numeric(6, 5) NOT NULL,
	"waste_factor" numeric(5, 3) NOT NULL,
	"min_order_cents" integer NOT NULL,
	"review_order_cents" integer,
	"quantity_breaks" jsonb DEFAULT '[1,2,10,50,100,1000]'::jsonb NOT NULL,
	"quantity_discounts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"production_days" integer NOT NULL,
	"quote_valid_days" integer DEFAULT 30 NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rate_cards_margin_range" CHECK ("rate_cards"."margin" >= 0 and "rate_cards"."margin" < 1),
	CONSTRAINT "rate_cards_waste_range" CHECK ("rate_cards"."waste_factor" >= 1),
	CONSTRAINT "rate_cards_min_order" CHECK ("rate_cards"."min_order_cents" >= 0),
	CONSTRAINT "rate_cards_days" CHECK ("rate_cards"."production_days" > 0 and "rate_cards"."quote_valid_days" between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE "service_rates" (
	"rate_card_id" uuid NOT NULL,
	"service_id" text NOT NULL,
	"setup" numeric(12, 5) DEFAULT 0 NOT NULL,
	"per_part" numeric(12, 5) DEFAULT 0 NOT NULL,
	"per_sq_ft" numeric(12, 5) DEFAULT 0 NOT NULL,
	"extra_days" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "service_rates_rate_card_id_service_id_pk" PRIMARY KEY("rate_card_id","service_id"),
	CONSTRAINT "service_rates_not_negative" CHECK ("service_rates"."setup" >= 0 and "service_rates"."per_part" >= 0 and "service_rates"."per_sq_ft" >= 0 and "service_rates"."extra_days" >= 0)
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" "service_kind" NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"part_kinds" jsonb NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"preselected" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sheet_rates" (
	"rate_card_id" uuid NOT NULL,
	"sheet_stock_id" uuid NOT NULL,
	"material_per_sq_ft" numeric(12, 5) NOT NULL,
	"cut_per_in" numeric(12, 5) NOT NULL,
	"cut_start" numeric(12, 5) NOT NULL,
	"setup" numeric(12, 5) NOT NULL,
	"bend_each" numeric(12, 5),
	"bend_setup" numeric(12, 5) DEFAULT 0 NOT NULL,
	"max_length_in" numeric(9, 4) NOT NULL,
	"max_width_in" numeric(9, 4) NOT NULL,
	"min_length_in" numeric(9, 4) NOT NULL,
	"min_width_in" numeric(9, 4) NOT NULL,
	"min_hole_in" numeric(9, 4) NOT NULL,
	"max_bend_length_in" numeric(9, 4),
	CONSTRAINT "sheet_rates_rate_card_id_sheet_stock_id_pk" PRIMARY KEY("rate_card_id","sheet_stock_id"),
	CONSTRAINT "sheet_rates_not_negative" CHECK ("sheet_rates"."material_per_sq_ft" >= 0 and "sheet_rates"."cut_per_in" >= 0 and "sheet_rates"."cut_start" >= 0 and "sheet_rates"."setup" >= 0 and "sheet_rates"."bend_setup" >= 0 and coalesce("sheet_rates"."bend_each", 0) >= 0),
	CONSTRAINT "sheet_rates_size_order" CHECK ("sheet_rates"."max_length_in" >= "sheet_rates"."max_width_in" and "sheet_rates"."min_length_in" >= "sheet_rates"."min_width_in" and "sheet_rates"."max_width_in" >= "sheet_rates"."min_width_in")
);
--> statement-breakpoint
CREATE TABLE "sheet_stock" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"material_id" text NOT NULL,
	"thickness_in" numeric(9, 4) NOT NULL,
	"label" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "sheet_stock_material_thickness" UNIQUE("material_id","thickness_in"),
	CONSTRAINT "sheet_stock_thickness_positive" CHECK ("sheet_stock"."thickness_in" > 0)
);
--> statement-breakpoint
CREATE TABLE "shipping_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rate_card_id" uuid NOT NULL,
	"name" text NOT NULL,
	"carrier" text NOT NULL,
	"base_cents" integer NOT NULL,
	"per_lb_cents" integer NOT NULL,
	"min_days" integer NOT NULL,
	"max_days" integer NOT NULL,
	"max_weight_lb" numeric(8, 2) NOT NULL,
	"max_length_in" numeric(9, 4) NOT NULL,
	"max_length_plus_girth_in" numeric(9, 4) NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "shipping_rates_not_negative" CHECK ("shipping_rates"."base_cents" >= 0 and "shipping_rates"."per_lb_cents" >= 0),
	CONSTRAINT "shipping_rates_days" CHECK ("shipping_rates"."min_days" >= 0 and "shipping_rates"."max_days" >= "shipping_rates"."min_days")
);
--> statement-breakpoint
CREATE TABLE "tube_rates" (
	"rate_card_id" uuid NOT NULL,
	"tube_stock_id" uuid NOT NULL,
	"material_per_ft" numeric(12, 5) NOT NULL,
	"cut_per_in" numeric(12, 5) NOT NULL,
	"cut_start" numeric(12, 5) NOT NULL,
	"setup" numeric(12, 5) NOT NULL,
	"max_length_in" numeric(9, 4) NOT NULL,
	"min_length_in" numeric(9, 4) NOT NULL,
	"min_hole_in" numeric(9, 4) NOT NULL,
	CONSTRAINT "tube_rates_rate_card_id_tube_stock_id_pk" PRIMARY KEY("rate_card_id","tube_stock_id"),
	CONSTRAINT "tube_rates_not_negative" CHECK ("tube_rates"."material_per_ft" >= 0 and "tube_rates"."cut_per_in" >= 0 and "tube_rates"."cut_start" >= 0 and "tube_rates"."setup" >= 0),
	CONSTRAINT "tube_rates_size_order" CHECK ("tube_rates"."max_length_in" >= "tube_rates"."min_length_in")
);
--> statement-breakpoint
CREATE TABLE "tube_stock" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"material_id" text NOT NULL,
	"profile" "tube_profile" NOT NULL,
	"width_in" numeric(9, 4) NOT NULL,
	"height_in" numeric(9, 4) NOT NULL,
	"wall_in" numeric(9, 4) NOT NULL,
	"label" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "tube_stock_material_size" UNIQUE("material_id","profile","width_in","height_in","wall_in"),
	CONSTRAINT "tube_stock_width_is_larger" CHECK ("tube_stock"."width_in" >= "tube_stock"."height_in"),
	CONSTRAINT "tube_stock_equal_sides" CHECK ("tube_stock"."profile" = 'rect' or "tube_stock"."width_in" = "tube_stock"."height_in"),
	CONSTRAINT "tube_stock_wall_fits" CHECK ("tube_stock"."wall_in" > 0 and "tube_stock"."wall_in" * 2 < "tube_stock"."height_in")
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"purpose" "file_purpose" NOT NULL,
	"storage_key" text NOT NULL,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer,
	"uploaded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "files_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "parts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"status" "part_status" DEFAULT 'uploading' NOT NULL,
	"format" "cad_format" NOT NULL,
	"source_file_id" uuid NOT NULL,
	"glb_file_id" uuid,
	"svg_file_id" uuid,
	"units_override" text,
	"analysis" jsonb,
	"reader_version" text,
	"error" jsonb,
	"analyzed_at" timestamp with time zone,
	"configuration" jsonb,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cart_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cart_id" uuid NOT NULL,
	"quote_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cart_items_cart_quote" UNIQUE("cart_id","quote_id")
);
--> statement-breakpoint
CREATE TABLE "carts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"status" "cart_status" DEFAULT 'active' NOT NULL,
	"name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "custom_quote_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"part_id" uuid NOT NULL,
	"status" "custom_quote_status" DEFAULT 'new' NOT NULL,
	"configuration" jsonb,
	"quantity" integer NOT NULL,
	"contact_name" text NOT NULL,
	"contact_email" text NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"admin_note" text DEFAULT '' NOT NULL,
	"quote_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "custom_quote_requests_quantity" CHECK ("custom_quote_requests"."quantity" > 0),
	CONSTRAINT "custom_quote_requests_answer" CHECK ("custom_quote_requests"."status" <> 'answered' or "custom_quote_requests"."quote_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "order_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"status" "order_status",
	"message" text NOT NULL,
	"visible_to_customer" boolean DEFAULT false NOT NULL,
	"actor_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"part_id" uuid NOT NULL,
	"quote_id" uuid NOT NULL,
	"part_name" text NOT NULL,
	"description" text NOT NULL,
	"configuration" jsonb NOT NULL,
	"analysis" jsonb,
	"quantity" integer NOT NULL,
	"unit_price_cents" integer NOT NULL,
	"total_cents" bigint NOT NULL,
	CONSTRAINT "order_items_total" CHECK ("order_items"."total_cents" = "order_items"."unit_price_cents"::bigint * "order_items"."quantity")
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" integer DEFAULT nextval('order_numbers') NOT NULL,
	"owner_id" text NOT NULL,
	"status" "order_status" DEFAULT 'pending_payment' NOT NULL,
	"access_token" text DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') NOT NULL,
	"contact_email" text NOT NULL,
	"shipping_address" jsonb NOT NULL,
	"shipping" jsonb NOT NULL,
	"po_number" text,
	"subtotal_cents" bigint NOT NULL,
	"shipping_cents" bigint NOT NULL,
	"tax_cents" bigint NOT NULL,
	"total_cents" bigint NOT NULL,
	"stripe_checkout_session_id" text,
	"stripe_payment_intent_id" text,
	"paid_at" timestamp with time zone,
	"estimated_ship_date" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_number_unique" UNIQUE("number"),
	CONSTRAINT "orders_access_token_unique" UNIQUE("access_token"),
	CONSTRAINT "orders_stripe_checkout_session_id_unique" UNIQUE("stripe_checkout_session_id"),
	CONSTRAINT "orders_stripe_payment_intent_id_unique" UNIQUE("stripe_payment_intent_id"),
	CONSTRAINT "orders_not_negative" CHECK ("orders"."subtotal_cents" > 0 and "orders"."shipping_cents" >= 0 and "orders"."tax_cents" >= 0),
	CONSTRAINT "orders_total" CHECK ("orders"."total_cents" = "orders"."subtotal_cents" + "orders"."shipping_cents" + "orders"."tax_cents")
);
--> statement-breakpoint
CREATE TABLE "quote_costs" (
	"quote_id" uuid PRIMARY KEY NOT NULL,
	"breakdown" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"part_id" uuid NOT NULL,
	"source" "quote_source" DEFAULT 'instant' NOT NULL,
	"rate_card_id" uuid,
	"configuration" jsonb NOT NULL,
	"analysis" jsonb,
	"quantity" integer NOT NULL,
	"unit_price_cents" integer NOT NULL,
	"total_cents" bigint NOT NULL,
	"production_days" integer NOT NULL,
	"shipping_cents" integer,
	"unit_weight_lb" numeric(10, 4) NOT NULL,
	"unit_size_in" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotes_quantity_positive" CHECK ("quotes"."quantity" > 0),
	CONSTRAINT "quotes_shipping" CHECK ("quotes"."shipping_cents" is null or ("quotes"."source" = 'custom' and "quotes"."shipping_cents" >= 0)),
	CONSTRAINT "quotes_weight_positive" CHECK ("quotes"."unit_weight_lb" > 0),
	CONSTRAINT "quotes_price_positive" CHECK ("quotes"."unit_price_cents" > 0),
	CONSTRAINT "quotes_total" CHECK ("quotes"."total_cents" = "quotes"."unit_price_cents"::bigint * "quotes"."quantity"),
	CONSTRAINT "quotes_rate_card" CHECK ("quotes"."source" = 'custom' or "quotes"."rate_card_id" is not null),
	CONSTRAINT "quotes_analysis" CHECK ("quotes"."source" = 'custom' or "quotes"."analysis" is not null),
	CONSTRAINT "quotes_custom_source" CHECK ("quotes"."source" = 'custom' or "quotes"."configuration"->>'process' <> 'custom')
);
--> statement-breakpoint
CREATE TABLE "shipments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"carrier" text NOT NULL,
	"tracking_number" text NOT NULL,
	"shipped_at" timestamp with time zone NOT NULL,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stripe_events" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_cards" ADD CONSTRAINT "rate_cards_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_rates" ADD CONSTRAINT "service_rates_rate_card_id_rate_cards_id_fk" FOREIGN KEY ("rate_card_id") REFERENCES "public"."rate_cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_rates" ADD CONSTRAINT "service_rates_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_rates" ADD CONSTRAINT "sheet_rates_rate_card_id_rate_cards_id_fk" FOREIGN KEY ("rate_card_id") REFERENCES "public"."rate_cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_rates" ADD CONSTRAINT "sheet_rates_sheet_stock_id_sheet_stock_id_fk" FOREIGN KEY ("sheet_stock_id") REFERENCES "public"."sheet_stock"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_stock" ADD CONSTRAINT "sheet_stock_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipping_rates" ADD CONSTRAINT "shipping_rates_rate_card_id_rate_cards_id_fk" FOREIGN KEY ("rate_card_id") REFERENCES "public"."rate_cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tube_rates" ADD CONSTRAINT "tube_rates_rate_card_id_rate_cards_id_fk" FOREIGN KEY ("rate_card_id") REFERENCES "public"."rate_cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tube_rates" ADD CONSTRAINT "tube_rates_tube_stock_id_tube_stock_id_fk" FOREIGN KEY ("tube_stock_id") REFERENCES "public"."tube_stock"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tube_stock" ADD CONSTRAINT "tube_stock_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_source_file_id_files_id_fk" FOREIGN KEY ("source_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_glb_file_id_files_id_fk" FOREIGN KEY ("glb_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_svg_file_id_files_id_fk" FOREIGN KEY ("svg_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_carts_id_fk" FOREIGN KEY ("cart_id") REFERENCES "public"."carts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_quote_requests" ADD CONSTRAINT "custom_quote_requests_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_quote_requests" ADD CONSTRAINT "custom_quote_requests_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_quote_requests" ADD CONSTRAINT "custom_quote_requests_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_costs" ADD CONSTRAINT "quote_costs_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_part_id_parts_id_fk" FOREIGN KEY ("part_id") REFERENCES "public"."parts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_rate_card_id_rate_cards_id_fk" FOREIGN KEY ("rate_card_id") REFERENCES "public"."rate_cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "rate_cards_active_from_idx" ON "rate_cards" USING btree ("active_from");--> statement-breakpoint
CREATE INDEX "shipping_rates_card_idx" ON "shipping_rates" USING btree ("rate_card_id");--> statement-breakpoint
CREATE INDEX "files_owner_idx" ON "files" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "parts_owner_idx" ON "parts" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "carts_owner_idx" ON "carts" USING btree ("owner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "carts_one_active_per_owner" ON "carts" USING btree ("owner_id") WHERE "carts"."status" = 'active';--> statement-breakpoint
CREATE INDEX "custom_quote_requests_owner_idx" ON "custom_quote_requests" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "custom_quote_requests_status_idx" ON "custom_quote_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "order_events_order_idx" ON "order_events" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "order_items_order_idx" ON "order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "orders_owner_idx" ON "orders" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_status_idx" ON "orders" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "quotes_part_idx" ON "quotes" USING btree ("part_id");--> statement-breakpoint
CREATE INDEX "shipments_order_idx" ON "shipments" USING btree ("order_id");