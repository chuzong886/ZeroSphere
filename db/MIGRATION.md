# 云端迁移说明

本目录保存 Qoder Sites 数据库迁移的评审输入。发布尚未执行；迁移只能在用户验收并批准上线后，通过 Sites 管理工具创建、检查并应用。

## 0001_init.sql

- 6 条语句：4 张表 + 2 个索引，低于单次 20 条上限。
- 表：`app.profiles`、`app.events`、`app.snapshots`、`app.food_barcode_cache`。
- 索引：`events_owner_date_idx`、`food_barcode_cache_expiry_idx`。
- `accessPolicies: []`：四张表不向浏览器开放，仅由 `app` Function 通过服务端 `owner_id` 访问。
- 只使用受支持类型：`text`、`uuid`、`timestamptz`、`jsonb`、`integer`（未使用 CHECK、触发器、自定义函数或数组）。
- `local_date` 使用 `text` 保存 `YYYY-MM-DD`。

## 上线时的顺序

1. 读取 `get_site(include: ["backend"])`，确认 Functions 与 Database 已按授权启用，访问模型为 `function_backend`。
2. 读取 `get_database_schema` 获取当前结构和 `schemaRef`。
3. 用本文件 SQL 与 `accessPolicies: []` 创建迁移计划，检查计划后只应用该计划的 `planRef`。
4. 应用成功后刷新 schema，保存新的 `schemaRef` 与同一个 `projectId`。
5. 以 `webDirectory: dist`、`functionDirectory: functions`、`databaseAccess: read_write`、相同 `schemaRef` 准备并发布。

变更表结构后必须重新读取 schema，不能复用旧 `schemaRef`。

## 本地校验

```sh
npm run validate:migration
npm run test -- functions/tests
```

`validate:migration` 检查语句数量、语句形式与列类型；Function 测试使用内存数据库，不连接云端。