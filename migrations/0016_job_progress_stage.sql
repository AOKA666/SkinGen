-- Track live server-side generation stage (preparing -> analyzing -> rendering -> reviewing).
ALTER TABLE jobs ADD COLUMN progress_stage TEXT;
