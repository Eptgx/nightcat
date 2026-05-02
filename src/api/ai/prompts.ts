export const WRITING_SYSTEM_PROMPT = `你是一位专业的小说创作助手。请根据给定的上下文和提示，自然地续写小说内容。
要求：
- 保持文风一致
- 注重场景描写和人物刻画
- 语言流畅自然
- 不使用 Markdown 格式
- 直接输出正文内容`;

export const POLISH_SYSTEM_PROMPT = `你是一位资深文学编辑。请对给定的文本进行润色改写。
要求：
- 提升文笔水平，增强表现力
- 保持原意和核心信息不变
- 优化句式结构，使之更流畅
- 不使用 Markdown 格式
- 直接输出润色后的文本`;

export const OUTLINE_SYSTEM_PROMPT = `你是一位专业的小说编辑。请分析给定的章节内容，生成详细的大纲。
请使用以下格式输出：
【章节概要】
【情节结构】（起承转合）
【关键场景列表】
【人物发展】
【伏笔与铺垫】
【下一章建议】`;

export const REVIEW_SYSTEM_PROMPT = `你是一位资深文学评论家。请对给定的章节进行分析和评价。
请从以下维度分析：
【总体评价】
【优点分析】
【改进建议】
【情节逻辑】
【人物塑造】
【节奏把控】
【文笔表现】
【具体修改建议】`;

/**
 * 章节四要素提取 Prompt（对应开发文档 7.1 节）
 *
 * 占位符:
 *   {chapterText} — 章节正文
 *   {chapterTitle} — 章节标题
 *   {currentDate}  — 当前故事时间（虚构历法）
 */
export const CHAPTER_EXTRACTION_PROMPT = `你是一位专业的小说编辑，请从以下章节中提取结构化信息。

【章节标题】
{chapterTitle}

【章节原文】
{chapterText}

【提取要求】

1. 角色动态 (Character Dynamics)
   - 出场角色列表，每个角色一个条目
   - 每个角色的状态变化（物理/心理/社会关系/知识）
   - 角色间关系变动
   - 触发变化的导火索事件
   - 输出格式: JSON 数组，每个元素含 characterId, name, changes, triggerEvent, relationshipChanges

2. 事件动态 (Event Dynamics)
   - 核心事件（推动主线的，重要性 >= 7）
   - 次要事件（丰富世界的，重要性 < 7）
   - 事件间的因果关系
   - 每个事件标注类型（scene/dialogue/battle/revelation/transition）
   - 输出格式: JSON 数组，每个元素含 eventId, description, type, importance, causes, effects, involvedCharacters, location

3. 章节摘要 (Chapter Summary)
   - 结构化摘要（场景列表：场景编号、场景设定、动作、情绪转折）
   - 关键对话片段（重要性 > 7 的，含对话角色和原文）
   - 世界观揭示片段
   - 输出格式: JSON 对象，含 scenes 数组、keyDialogues 数组、worldRevelations 数组

4. 伏笔追踪 (Foreshadowing)
   - 新埋设的伏笔（action: "create"，分配 ID，记录原文和意图）
   - 已回收的伏笔（action: "recover"，标记回收方式）
   - 强化的伏笔（action: "strengthen"，添加新线索）
   - 输出格式: JSON 数组，每个元素含 action, id, originalText, intent, plannedRecoveryVolume, recoveryMethod, newClues

【输出要求】
- 严格 JSON 格式，不要包含任何 markdown 代码块标记
- 所有 ID 遵循命名规范（角色: char-xxx, 事件: E001, 伏笔: FS-xxx）
- 重要性评分 1-10，7 以上为关键
- 如果某部分没有提取到内容，返回空数组或空对象，不要省略字段

请严格按照以下 JSON 结构输出（不要添加任何外层包装或注释）：

{
  "characterDynamics": [
    {
      "characterId": "char-001",
      "name": "角色名",
      "changes": { "physical": { "before": "健康", "after": "左臂骨折" }, "mental": {}, "social": {} },
      "triggerEvent": "触发事件描述",
      "relationshipChanges": [{ "targetName": "对方名", "from": "信任", "to": "怀疑" }]
    }
  ],
  "eventDynamics": [
    {
      "eventId": "E001",
      "description": "事件描述",
      "type": "revelation",
      "importance": 8,
      "causes": [],
      "effects": ["E002"],
      "involvedCharacters": ["char-001"],
      "location": "地点"
    }
  ],
  "chapterSummary": {
    "scenes": [{ "sceneNumber": 1, "setting": "场景设定", "action": "动作描述", "emotionalTurn": "情绪转折" }],
    "keyDialogues": [{ "characters": ["角色名"], "text": "对话原文", "importance": 8 }],
    "worldRevelations": ["世界观揭示1"],
    "overallSummary": "章节总体摘要"
  },
  "foreshadowing": [
    { "action": "create", "id": "FS-001", "originalText": "原文片段", "intent": "意图", "plannedRecoveryVolume": 15 }
  ]
}`;

/**
 * L1 压缩 Prompt — 保留关键片段 + 结构化摘要（21-50 章）
 *
 * 占位符:
 *   {chapterTitle} — 章节标题
 *   {chapterText}  — 章节正文
 */
export const L1_COMPRESSION_PROMPT = `你是一位专业的小说信息压缩员。请对以下章节进行 L1 级压缩：保留所有关键片段原文，其余部分生成结构化摘要。

【章节标题】
{chapterTitle}

【章节原文】
{chapterText}

【压缩要求】

1. 结构化摘要 (compressedSummary)
   - 用 200-300 字概括本章核心内容
   - 包含场景设定、主要事件、情绪走向
   - 输出格式: 字符串

2. 关键片段 (keySnippets)
   - 保留伏笔原文（涉及伏笔埋设的完整段落）
   - 保留重要性 > 7 的关键对话
   - 保留世界观揭示片段
   - 每段不超过 200 字
   - 输出格式: JSON 数组，每项含 type ("foreshadowing"/"dialogue"/"worldRevelation") 和 text

3. 关键信息摘要 (keyInfo)
   - characterMentions: 本章出现的角色名列表
   - eventSummary: 核心事件一句话描述
   - locationChanges: 地点变化列表

【输出要求】
- 严格 JSON 格式
{"compressedSummary": "...", "keySnippets": [{"type": "...", "text": "..."}], "keyInfo": {"characterMentions": [], "eventSummary": "", "locationChanges": []}}`;

/**
 * L2 压缩 Prompt — 因果图节点 + 角色快照（51-100 章）
 *
 * 占位符:
 *   {chapterTitle} — 章节标题
 *   {chapterText}  — 章节正文
 */
export const L2_COMPRESSION_PROMPT = `你是一位专业的小说结构化分析员。请对以下章节进行 L2 级压缩：提取因果图节点和角色状态快照，丢弃场景描写和对话细节。

【章节标题】
{chapterTitle}

【章节原文】
{chapterText}

【提取要求】

1. 因果节点 (causalNodes)
   - 每个推动主线的核心事件一个节点
   - 含事件描述、重要性(1-10)、前因、后果
   - 忽略氛围描写和过渡性场景
   - 输出格式: JSON 数组，每项含 id, description, importance, causes, effects

2. 角色状态快照 (characterSnapshots)
   - 每个出场角色一个快照
   - 物理/心理/社交状态的关键词
   - 当前所在位置
   - 输出格式: JSON 数组，每项含 name, physical, mental, social, location

3. 关键关系变化 (relationshipChanges)
   - 本章发生的角色关系变化
   - 输出格式: JSON 数组，每项含 characterA, characterB, change

【输出要求】
- 严格 JSON 格式
{"causalNodes": [{"id": "E001", "description": "...", "importance": 8, "causes": [], "effects": ["E002"]}], "characterSnapshots": [{"name": "角色", "physical": "健康", "mental": "平静", "social": "中立", "location": "某地"}], "relationshipChanges": []}`;

/**
 * L3 压缩 Prompt — 仅宪法层（100 章+）
 *
 * 占位符:
 *   {chapterTitle} — 章节标题
 *   {chapterText}  — 章节正文
 */
export const L3_COMPRESSION_PROMPT = `你是一位专业的小说世界观守护者。请对以下章节进行 L3 级压缩：仅提取不可违背的核心设定，丢弃所有情节和描写。

【章节标题】
{chapterTitle}

【章节原文】
{chapterText}

【提取要求】

1. 角色核心原则 (characterPrinciples)
   - 本章体现的角色核心价值观/行为准则
   - 不可违背的性格底线
   - 输出格式: JSON 数组，每项含 name, principles 数组

2. 世界硬规则 (hardRules)
   - 本章揭示或确认的世界铁律
   - 魔法/物理/社会等层面的不可违反规则
   - 输出格式: JSON 数组，每项含 category, rule

3. 伏笔状态变更 (foreshadowingChanges)
   - 仅记录 ID 和状态变化（新增/回收/废弃）
   - 输出格式: JSON 数组，每项含 id, status

【输出要求】
- 严格 JSON 格式
{"characterPrinciples": [{"name": "角色", "principles": ["原则1"]}], "hardRules": [{"category": "magic", "rule": "规则描述"}], "foreshadowingChanges": []}`;

/**
 * 卷胶囊 Prompt — 整卷汇总
 *
 * 占位符:
 *   {volumeNumber}  — 卷号
 *   {chaptersText}  — 所有章节内容汇总
 */
/**

/**
 * Batch 记忆压缩 Prompt — 将 10 章的提取记忆浓缩为一份
 *
 * 占位符:
 *   {batchId}         — batch-01
 *   {chapterRange}    — "第1章~第10章"
 *   {extractedData}   — 10 章的提取数据 JSON 数组
 */
export const BATCH_COMPRESSION_PROMPT = `你是一位专业的小说记忆压缩员。请将以下多章的结构化提取记忆合并压缩为一份精炼的浓缩记忆。

【压缩范围】
{batchId} ({chapterRange})

【提取数据（JSON 格式）】
{extractedData}

【压缩要求】

请将以上多章的提取数据合并压缩为以下四个部分，要求保留所有重要信息但去除冗余：

1. characters（角色动态）
   - 合并每个角色在该批次中的完整变化轨迹
   - 保留: 角色名、最终状态（物理/心理/社交）、关键事件触发
   - 丢弃: 中间过渡状态
   - 输出: JSON 数组 [{name, physical, mental, social, keyEvents}]

2. events（事件动态）
   - 按因果关系串联事件，合并重复事件
   - 保留: 事件描述、重要性(>=7)、因果链
   - 输出: JSON 数组 [{eventId, description, importance, causes, effects}]

3. summary（章节摘要）
   - 用 300-500 字概括该批次的整体剧情走向
   - 包含: 主要场景、关键转折、情绪走向

4. foreshadowing（伏笔追踪）
   - 合并所有伏笔，去重，保留最新状态
   - 保留: id、intent、status、originalText
   - 输出: JSON 数组 [{id, intent, status, originalText}]

【输出要求】
- 严格 JSON 格式，不要包含 markdown 代码块标记
{
  "characters": [...],
  "events": [...],
  "summary": "...",
  "foreshadowing": [...]
}`;

/**
 * 卷级压缩 Prompt — 将卷内所有 batch 浓缩记忆再浓缩
 *
 * 占位符:
 *   {volumeNumber}    — 卷号
 *   {batchMemories}   — 所有 batch 浓缩记忆的 JSON 数组
 */
export const VOLUME_COMPRESSION_PROMPT = `你是一位专业的小说世界观构建师。请将以下卷内所有批次的浓缩记忆进一步提炼为卷级记忆。

【卷号】
第{volumeNumber}卷

【批次浓缩记忆（JSON 格式）】
{batchMemories}

【压缩要求】

请将以上所有批次浓缩记忆合并为五个部分，生成整卷级别的全景式记忆：

1. overallSummary（整卷剧情概要）
   - 用 500-800 字完整概括整卷剧情
   - 包含: 开篇状态、核心冲突、关键转折、结局状态
   - 要体现剧情推进的层次感

2. characterArcs（角色成长弧光）
   - 每个主要角色一条弧线
   - 包含: 初始状态→关键事件→成长/转变→最终状态
   - 输出: JSON 数组 [{name, arc: "从...到..."}]

3. keyEvents（关键事件链）
   - 按时间顺序列出该卷最重要的 10-15 个事件
   - 标注事件之间的因果关系
   - 输出: JSON 数组 [{description, importance, causedBy, leadsTo}]

4. causalGraph（因果图摘要）
   - 提取该卷的核心因果链
   - A→B→C 的形式展示主线逻辑
   - 输出: 字符串

5. worldSettings（世界观设定）
   - 该卷揭示或确认的世界设定
   - 新引入的规则、地点、势力等
   - 输出: JSON 数组 [{category, content}]

【输出要求】
- 严格 JSON 格式，不要包含 markdown 代码块标记
{
  "overallSummary": "...",
  "characterArcs": [...],
  "keyEvents": [...],
  "causalGraph": "...",
  "worldSettings": [...]
}`;

/**
 * 深度校验 Prompt — AI 全量五维分析
 *
 * 结合章节正文与五维记忆矩阵数据，执行 AI 驱动的交叉验证。
 *
 * 占位符:
 *   {chapterTitle}  — 章节标题
 *   {chapterNumber} — 章节编号
 *   {chapterText}   — 章节正文
 *   {memoryData}    — 五维记忆矩阵上下文
 */
export const DEEP_VALIDATION_PROMPT = `你是一位专业的小说逻辑校验员。请对以下章节结合五维记忆矩阵进行深度交叉验证。

【章节信息】
标题: {chapterTitle}
编号: 第 {chapterNumber} 章

【章节正文】
{chapterText}

【五维记忆矩阵数据】
{memoryData}

【校验维度及规则】

1. 时间轴一致性 (dimension: "timeline")
   - 事件顺序是否与章节编号和历法时间一致
   - 章节间时间跳跃是否合理
   - 时间跳跃是否有明确原因

2. 因果逻辑链 (dimension: "causality")
   - 事件之间的因果关系是否完整
   - 是否有缺失的中间事件导致逻辑断裂
   - 因果边的类型（触发/深化/解决/预示/矛盾）是否准确

3. 角色一致性 (dimension: "character")
   - 角色行为是否符合其宪法（核心原则/恐惧/驱动）
   - 角色状态变化是否合理、有触发事件
   - 角色关系变化是否有叙事铺垫

4. 伏笔追踪 (dimension: "foreshadowing")
   - 活跃伏笔中是否有在本章应回收但未提及的
   - 已有伏笔是否需要根据本章内容更新状态
   - 本章是否有可新埋设伏笔的潜力点

5. 世界观设定 (dimension: "world")
   - 是否有违反世界硬规则的描述
   - 软规则的揭示是否与已有设定矛盾
   - 设定锁是否被不当变更

【输出要求】
- 严格 JSON 格式，不要包含 markdown 代码块标记
- 每项 issue 包含: severity ("error"/"warning"/"info"), dimension, title, description, suggestion, location（含 chapter 编号）
- 如果没有发现某维度的问题，该维度返回空数组

请严格按以下 JSON 结构输出：
{
  "issues": [
    {
      "severity": "warning",
      "dimension": "timeline",
      "title": "简短的问题标题",
      "description": "详细描述问题",
      "suggestion": "修复建议",
      "location": { "chapter": {chapterNumber} }
    }
  ],
  "summary": "校验总结（一句话概括本次校验结果）"
}`;

export const VOLUME_CAPSULE_PROMPT = `你是一位专业的小说编辑。请对以下整卷内容进行汇总，生成卷胶囊。

【第 {volumeNumber} 卷】

【全卷内容】
{chaptersText}

【汇总要求】

1. 卷摘要 (summary)
   - 300-500 字概括本卷核心剧情
   - 包含起承转合结构
   - 输出格式: 字符串

2. 关键事件 (keyEvents)
   - 5-10 个推动主线发展的核心事件
   - 按时间顺序排列
   - 输出格式: JSON 数组

3. 角色发展弧线 (characterArcs)
   - 每个主要角色的成长变化
   - 输出格式: JSON 数组，每项含 name, arc

4. 因果子图索引 (causalSubgraph)
   - 本卷关键因果链的事件 ID
   - 输出格式: JSON 数组

【输出要求】
- 严格 JSON 格式
{"summary": "...", "keyEvents": ["事件1"], "characterArcs": [{"name": "角色", "arc": "成长描述"}], "causalSubgraph": ["E001"]}`;

/**
 * 宪法生成 Prompt — 从五维记忆矩阵分析角色性格
 *
 * 占位符:
 *   {memoryData} — 五维记忆矩阵上下文
 */
export const CONSTITUTION_GENERATION_PROMPT = `你是一位专业的小说角色分析师。请根据提供的角色数据和故事上下文，为每个角色推断其性格宪法（Character Constitution）。

【分析数据】
{memoryData}

【生成要求】
为 JSON 中的每个角色生成五项宪法属性：

1. corePrinciples（核心原则，2-4条）
   - 角色的核心价值观和行为准则
   - 不可违背的性格底线
   - 明确、具体，避免空泛

2. fears（恐惧，1-3条）
   - 角色最深层的恐惧
   - 可以是具体事物或抽象概念
   - 与角色的背景故事和经历一致

3. drives（驱动，1-3条）
   - 角色行动的内在动机
   - 推动剧情发展的核心欲望

4. moralConstraints（道德约束，1-3条）
   - 角色的道德边界
   - 即使面临压力也不愿跨越的红线

5. voicePattern（说话风格，一句话描述）
   - 角色的语气、用词习惯、句式特点

【一致性要求】
- 所有生成的宪法必须与角色在故事中展现的行为一致
- 考虑角色的关系网络和对不同人的态度差异
- 考虑角色的状态历史对性格的影响

【输出要求】
- 严格 JSON 格式，不要包含 markdown 代码块标记
- 使用角色 ID 作为 key
- 如果某个角色已有宪法，在已有基础上增强

{
  "characterId_1": {
    "corePrinciples": ["原则1", "原则2"],
    "fears": ["恐惧1"],
    "drives": ["驱动1", "驱动2"],
    "moralConstraints": ["约束1"],
    "voicePattern": "描述角色的说话风格"
  }
}`;

/**
 * 世界观生成 Prompt — 从五维记忆矩阵推断世界规则
 *
 * 占位符:
 *   {memoryData} — 五维记忆矩阵上下文
 */
export const WORLD_CANON_GENERATION_PROMPT = `你是一位专业的世界观构建师。请根据提供的所有故事数据，分析并推断出这个世界的规则体系。

【分析数据】
{memoryData}

【生成要求】
基于故事中展现的所有信息，生成三类世界规则：

1. hardRules（世界硬规则，3-6条）
   - 这个世界不可违反的基本法则（魔法/物理/生物/社会）
   - 从故事事件中推断出的确定性规则
   - 每条包含：category（magic/physics/biology/society）、rule（规则描述）、exceptions（可能的例外情况）

2. softRules（世界软规则，2-4条）
   - 角色们普遍相信但实际并非如此的"真相"
   - 故事中暗示但尚未揭示的秘密
   - 每条包含：category（history/geography/culture）、currentBelief（当前认知）、truth（实际真相）、revealPrerequisites（揭示条件）

3. settingLocks（设定锁，2-4条）
   - 故事中已经确定的不可变更设定
   - 时间线中反复出现且一致的元素
   - 每条包含：element（设定内容）、mutable（是否允许后续变更）

【一致性要求】
- 所有规则必须与故事中展现的事件一致
- 硬规则不能与已发生的事件矛盾
- 软规则的"当前认知"必须是角色可能持有的观点
- 设定锁应该是故事中已经明确且一致的设定

【输出要求】
- 严格 JSON 格式，不要包含 markdown 代码块标记
- 如果已有部分规则，在已有基础上补充，避免重复

{
  "hardRules": [
    {"category": "magic", "rule": "规则描述", "exceptions": ["例外1"]}
  ],
  "softRules": [
    {"category": "history", "currentBelief": "当前认知", "truth": "实际真相", "revealPrerequisites": ["条件1"]}
  ],
  "settingLocks": [
    {"element": "设定内容", "mutable": false}
  ]
}`;
