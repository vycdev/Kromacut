// Validate community/ and rewrite community/index.json. Run with `npm run community:index`.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMUNITY_DIR, readCommunityFolder } from '../cli/communityFolder.ts';
import {
    formatCommunityProblems,
    serializeCommunityIndex,
    validateCommunityFolder,
} from '../src/lib/communityValidation.ts';

const { problems, index } = validateCommunityFolder(readCommunityFolder());
if (problems.length) {
    console.error(`Fix these community files first:\n\n${formatCommunityProblems(problems)}`);
    process.exit(1);
}
writeFileSync(join(COMMUNITY_DIR, 'index.json'), serializeCommunityIndex(index));
console.log(
    `community/index.json: ${index.profiles.length} profiles, ${index.palettes.length} palettes.`
);
