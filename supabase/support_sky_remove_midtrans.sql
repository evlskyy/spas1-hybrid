begin;

drop function if exists public.spas1_support_allow_checkout(text);
drop table if exists public.spas1_support_payments;
drop table if exists public.spas1_support_checkout_rate_limits;

commit;
