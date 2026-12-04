import { readFile, writeFile } from 'node:fs/promises';

const packageUrl = new URL('./node_modules/kafkajs/package.json', import.meta.url);
const sourceUrl = new URL('./node_modules/kafkajs/src/network/requestQueue/index.js', import.meta.url);
const packageJson = JSON.parse(await readFile(packageUrl, 'utf8'));
if (packageJson.version !== '2.2.4') {
  throw new Error(`The KafkaJS idle timer patch is pinned to 2.2.4; found ${packageJson.version}. Review before upgrading.`);
}

const source = await readFile(sourceUrl, 'utf8');
const before = `    if (!this.throttleCheckTimeoutId) {
      if (this.pending.length > 0) {
        scheduleAt = scheduleAt > 0 ? scheduleAt : CHECK_PENDING_REQUESTS_INTERVAL
      }
      this.throttleCheckTimeoutId = setTimeout(() => {`;
const after = `    if (!this.throttleCheckTimeoutId) {
      if (this.pending.length > 0) {
        scheduleAt = scheduleAt > 0 ? scheduleAt : CHECK_PENDING_REQUESTS_INTERVAL
      } else if (scheduleAt <= 0) {
        return
      }
      this.throttleCheckTimeoutId = setTimeout(() => {`;

if (source.includes(after)) {
  console.info('KafkaJS idle request queue patch is already applied.');
} else {
  const matches = source.split(before).length - 1;
  if (matches !== 1) throw new Error(`Expected one KafkaJS request-queue patch point; found ${matches}.`);
  await writeFile(sourceUrl, source.replace(before, after));
  console.info('Applied the pinned KafkaJS idle request queue patch.');
}
