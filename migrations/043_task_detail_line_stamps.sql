-- 任务详情逐行时间：与 detail 的行一一对应，记录每行最后一次变化的时间。
ALTER TABLE tasks ADD COLUMN detail_line_stamps JSON NULL AFTER detail;
