
1. 确认 Keychain 条目名是否存在（不打印密码内容）：
    `security find-generic-password -s "gemini" -a "antigravity"`

```bash
keychain: "/Users/ben/Library/Keychains/login.keychain-db"
version: 512
class: "genp"
attributes:
    0x00000007 <blob>="gemini"
    0x00000008 <blob>=<NULL>
    "acct"<blob>="antigravity"
    "cdat"<timedate>=0x32303236313231303030353031385A00  "20261210005018Z\000"
    "crtr"<uint32>=<NULL>
    "cusi"<sint32>=<NULL>
    "desc"<blob>=<NULL>
    "gena"<blob>=<NULL>
    "icmt"<blob>=<NULL>
    "invi"<sint32>=<NULL>
    "mdat"<timedate>=0x32303236313231303030353031385A00  "20261210005018Z\000"
    "nega"<sint32>=<NULL>
    "prot"<blob>=<NULL>
    "scrp"<sint32>=<NULL>
    "svce"<blob>="gemini"
    "type"<uint32>=<NULL>
```

2. 确认 `agy usage --json` 的输出结构（看是否已包含 email、plan、各模型 quota 和重置时间）：
```bash
{"conversation_id":"","status":"SUCCESS","response":"Gemini Models\tWeekly Limit Remaining\t1%\t2026-12-13T01:05:39Z\nGemini Models\tFive Hour Limit Remaining\t96%\t2026-12-10T05:18:57Z\nClaude and GPT models\tWeekly Limit Remaining\t100%\t\nClaude and GPT models\tFive Hour Limit Remaining\t100%\t\n","duration_seconds":0,"num_turns":0,"usage":{"input_tokens":0,"output_tokens":0,"thinking_tokens":0,"cache_read_tokens":0,"total_tokens":0},"command":{"name":"usage","data":{"description":"Within each group, models share a weekly limit and a 5-hour limit. Quota is consumed proportionally to the cost of the tokens. Thus, limits will last longer with shorter tasks or using more cost-effective models. The 5-hour limit smooths out aggregate demand to fairly distribute global capacity across all users, while your weekly limit is tied directly to your individual tier.","groups":[{"name":"Gemini Models","description":"Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Gemini 4 Hydrogen, Orchestrator (Neon), Orchestrator (Carbon), Orchestrator (Argon)","buckets":[{"id":"gemini-weekly","name":"Weekly Limit Remaining","description":"You have used some of your weekly limit, it will fully refresh in 3 days.","window":"weekly","remaining_fraction":0.01024151686578989,"reset_time":"2026-12-13T01:05:39Z"},{"id":"gemini-5h","name":"Five Hour Limit Remaining","description":"You have used some of your 5-hour limit, it will fully refresh in 4 hours, 23 minutes.","window":"5h","remaining_fraction":0.9560382962226868,"reset_time":"2026-12-10T05:18:57Z"}]},{"name":"Claude and GPT models","description":"Models within this group: Claude Opus 5.5, Claude Sonnet 5.5","buckets":[{"id":"3p-weekly","name":"Weekly Limit Remaining","window":"weekly","remaining_fraction":1},{"id":"3p-5h","name":"Five Hour Limit Remaining","window":"5h","remaining_fraction":1}]}]}}}
```

 3. 确认 ~/.gemini/antigravity-cli 下是否还有绑定账号的本地状态文件：
    `ls -la ~/.gemini/antigravity-cli`
```bash
drwxr-xr-x@  78 Ben  staff     2496 Dec 10 08:51 annotations
drwxr-xr-x@   3 Ben  staff       96 Nov 16 13:32 bin
drwxr-xr-x@ 116 Ben  staff     3712 Dec 10 08:51 brain
drwxr-xr-x@   8 Ben  staff      256 Dec  9 15:53 builtin
drwxr-xr-x@   8 Ben  staff      256 Dec 10 08:55 cache
lrwxr-xr-x@   1 Ben  staff       27 Dec 10 08:55 cli.log -> log/cli-20261210_085509.log
-rw-r--r--@   1 Ben  staff  9773056 Dec 10 08:55 conversation_summaries.db
drwxr-xr-x@ 115 Ben  staff     3680 Dec 10 08:55 conversations
drwxr-xr-x@   4 Ben  staff      128 Dec 10 08:55 crashes
drwx------@   2 Ben  staff       64 Nov 21 19:55 daemon
-rw-------@   1 Ben  staff   446584 Dec 10 08:51 history.jsonl
drwxr-xr-x@ 102 Ben  staff     3264 Dec 10 08:55 implicit
-rw-r--r--@   1 Ben  staff       36 Nov 16 11:47 installation_id
-rw-------@   1 Ben  staff    70250 Dec 10 08:53 jetbox_summaries_proto.pb
-rw-------@   1 Ben  staff      565 Nov 19 15:28 jetski_state.pbtxt
-rw-r--r--@   1 Ben  staff        0 Dec 10 08:47 last_check.timestamp
drwxr-xr-x@ 745 Ben  staff    23840 Dec 10 08:55 log
drwxr-xr-x@   4 Ben  staff      128 Dec  7 12:48 mcp
drwx------@   2 Ben  staff       64 Nov 16 13:32 persistent_terminals
drwxr-xr-x@   6 Ben  staff      192 Dec  9 23:30 plugin_data
drwxr-xr-x@  92 Ben  staff     2944 Dec 10 08:51 presence
-rw-------@   1 Ben  staff    11373 Dec 10 08:50 settings.json
drwx------@   3 Ben  staff       96 Dec  5 18:47 skills
drwxr-xr-x@   4 Ben  staff      128 Dec 10 08:47 updater
```
