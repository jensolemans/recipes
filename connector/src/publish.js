// Starts the "Publish recipes" workflow on GitHub after a change, so friends
// see it within minutes instead of at the next scheduled run. A newer run
// replaces one still going, so a row of saves ends in one publish.
//
// Needs the secret GITHUB_TOKEN (README.md says how to make it). Without it,
// or when GitHub does not answer, the schedule still picks the change up.

/** Whether a publish was started. Never throws: the save itself went fine. */
export async function startPublish(env) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return false;
  try {
    const res = await fetch(`${env.GITHUB_API || 'https://api.github.com'}/repos/${env.GITHUB_REPO}/actions/workflows/publish.yml/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'recipes-connector',
      },
      body: JSON.stringify({ ref: 'main' }),
    });
    if (!res.ok) console.error('publish not started', res.status);
    return res.ok;
  } catch (e) {
    console.error('publish not started', e.message);
    return false;
  }
}
