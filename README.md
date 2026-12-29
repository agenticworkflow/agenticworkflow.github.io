# agenticworkflow

Plan a workflow shared by agents, people and scripts, and find the gaps before you build it.

**Use it: https://agenticworkflow.github.io**

- Give each step an owner, what it needs, what it makes, and an approval gate if it needs one
- Steps connect when the names of outputs and inputs match, or when you pick a step to wait for
- Finds loops and inputs that nothing provides
- Draws the flow as SVG
- Exports Mermaid, JSON and SVG, and opens saved JSON
- Shares a plan through a link that holds the whole plan after the `#`

## Limits

- It plans workflows and does not run them.
- Up to 60 steps.
- Links have no branches or conditions. Every step that is linked will run.
- Large plans make long links that some apps cut off. Use JSON for those.
- Anyone who has a share link can read the plan.

## Develop

```sh
npm test        # needs Node 20 or later
npm start       # http://localhost:8000
```

There is no build step and there are no dependencies.

## License

MIT
