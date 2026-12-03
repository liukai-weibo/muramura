-- 任务分成「工作 / 生活」两套看板，各自四象限、各自长期池。
-- 既有任务默认归到工作，避免升级后被藏起来。
ALTER TABLE tasks
  ADD COLUMN scope VARCHAR(8) NOT NULL DEFAULT 'work' AFTER title,
  ADD KEY tasks_owner_scope_status (owner_user_id, scope, status);
