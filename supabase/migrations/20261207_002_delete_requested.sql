-- v1.1.3: az igénylő e-mailes "törlés" kérése nem töröl, csak jelzi a diszpécsernek (új állapot)
alter table hhkcar.requests drop constraint if exists requests_status_check;
alter table hhkcar.requests add constraint requests_status_check
  check (status in ('submitted','confirm_pending','confirmed','delete_requested','deleted'));
