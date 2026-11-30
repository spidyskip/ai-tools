import { spawnSync } from 'node:child_process';
import { buildMarketplace } from './build-marketplace.mjs';

function git(args, allowedStatuses = [0]) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  if (result.error) {
    throw result.error;
  }
  if (!allowedStatuses.includes(result.status)) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  }
  return { status: result.status, output: result.stdout.trim() };
}

try {
  if (process.argv.length !== 2) {
    throw new Error('Usage: node scripts/publish-marketplace.mjs');
  }
  if (git(['status', '--porcelain']).output) {
    throw new Error('Publishing requires a clean, disposable main checkout.');
  }
  const source = git(['rev-parse', 'HEAD']).output;
  git(['fetch', '--no-tags', 'origin', 'refs/heads/main']);
  if (source !== git(['rev-parse', 'FETCH_HEAD']).output) {
    console.log('Skipped publishing: a newer main snapshot is available.');
  } else {
    const remote = git(['ls-remote', '--exit-code', 'origin', 'refs/heads/marketplace'], [0, 2]);
    let parent = source;
    if (remote.status === 0) {
      git(['fetch', '--no-tags', 'origin', 'refs/heads/marketplace']);
      parent = git(['rev-parse', 'FETCH_HEAD']).output;
    }

    buildMarketplace();
    git(['add', '--all']);
    const tree = git(['write-tree']).output;
    if (remote.status === 0 && tree === git(['rev-parse', `${parent}^{tree}`]).output) {
      console.log('Marketplace snapshot unchanged; nothing to publish.');
    } else {
      const commit = git(['commit-tree', tree, '-p', parent,
        '-m', `Build marketplace from main ${source}`]).output;
      git(['push', 'origin', `${commit}:refs/heads/marketplace`]);
      console.log(`Published marketplace snapshot from main ${source}.`);
    }
  }
} catch (error) {
  console.error(`Publish failed: ${error.message}`);
  process.exitCode = 1;
}
