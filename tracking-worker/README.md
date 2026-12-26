# Flux tracking preview

The `flux-tracking` Worker serves the `public` directory from `codex/tracked-fragments`. Cloudflare Workers Builds runs in `/tracking-worker` with no build command and preview builds disabled. Its deploy command is

```sh
npx wrangler deploy --config ./wrangler.jsonc --name flux-tracking
```

Keep the working directory set to this folder. The repository root has a separate Wrangler configuration for `empty-rain-1dd3`.

After a successful deployment, open the new Worker URL, load a photo or video, and select **Tracked fragments** in Looks. Check that the graph includes **Region tracker** and that the preview responds when the input changes.
