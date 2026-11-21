# 内心自述层的通道侧接入（参考实现）

`feelEnabled: true` 时，插件会在注入里教模型在回复开头写一行 `（心：……）`。
这一行**必须由通道插件在发送前摘走**，否则会原样发给对方——所以没有摘行通道时请保持 `feelEnabled: false`。

摘下来的内容交给 `globalThis.__dshLongingNoteFeel({ text })`（dsh-longing 启动后挂在全局），
插件会存进状态文件的 `feelings`（环形 24 条，带七维快照），下一轮注入读回给模型。

## 最小实现（放在你的出站漏斗里，发送/过滤之前）

```js
const hearts = []
const stripped = String(text ?? '')
  .replace(/[（(]\s*心[里]?[：:]\s*([^）)]{1,300})[）)]/g, (_m, inner) => {
    const t = String(inner).trim()
    if (t) hearts.push(t)
    return ''
  })
  // 兜底：没闭合的（心：… 到文本结尾——流式分句截半 / 模型忘写右括号时，摘走不发出去
  .replace(/[（(]\s*心[里]?[：:][^）)]*$/g, (m) => {
    const t = String(m).replace(/^[（(]\s*心[里]?[：:]\s*/, '').trim()
    if (t) hearts.push(t)
    return ''
  })
for (const h of hearts) {
  try { globalThis.__dshLongingNoteFeel?.({ text: h }) } catch { /* 没装 longing 就只摘不存 */ }
}
// 之后照常走你自己的过滤与发送流程，内容用 stripped
```

## 要点

- **必须在 trim / 分句 / 过滤之前摘**：分句会把括号截半，过滤只会丢行、不会存档；
- 摘行动作不依赖 dsh-longing 在不在：钩子不存在时静默跳过，这行照样不会被发出去；
- 通道里**所有**「把模型的话发给对方」的路径都要挂（正文回复、工具发消息、主动消息）；
- 摘下的内容只进模型自己的本地状态文件，不外发；`feelEnabled: false` 时注入根本不会教这个格式。
- 摘行上限 300 字，比 `feelMaxChars` 的 schema 上限（200）宽：超长的先摘走、插件侧截断——宁可多摘，不可漏发；
- 查重由插件侧负责（逐字与明显包含、窗口 3 条）：通道侧不用去重，同一行重复交给它即可。
