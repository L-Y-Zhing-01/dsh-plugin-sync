#!/usr/bin/env node
/**
 * Lightweight repository documentation checks, usable without installing any
 * dependency. It validates JSON, relative Markdown links, and accidental local
 * paths/account fragments in public text files.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const errors = []
const textExtensions = new Set(['.md', '.json', '.yml', '.yaml', '.js', '.mjs'])
const skipDirectories = new Set(['node_modules', '.git', 'coverage', 'dist', 'tmp'])
// Patterns, not literal values: a checker that embeds the exact account or
// hostname it guards against publishes that value in the repository.
const personalPatterns = [
  /[A-Za-z]:\\LAN\\/i,
  /[A-Za-z]:\\Users\\/i,
  /@qq\.com\b/i,
  /\.lan\b/i,
]

function walk(directory) {
  const files = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (skipDirectories.has(entry.name)) continue
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...walk(absolute))
    else files.push(absolute)
  }
  return files
}

const files = walk(root).filter(file => textExtensions.has(path.extname(file)))
for (const file of files) {
  const relative = path.relative(root, file).replaceAll('\\', '/')
  const text = readFileSync(file, 'utf8')
  if (path.extname(file) === '.json') {
    try {
      JSON.parse(text)
    } catch (error) {
      errors.push(`${relative}: invalid JSON: ${error.message}`)
    }
  }
  if (path.extname(file) === '.md') {
    for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = match[1]
      if (/^(?:https?:|mailto:|#)/.test(target)) continue
      const clean = decodeURIComponent(target.split('#')[0])
      if (!clean) continue
      if (!existsSync(path.resolve(path.dirname(file), clean))) {
        errors.push(`${relative}: missing relative link target ${target}`)
      }
    }
  }
  if (relative !== 'scripts/check-docs.mjs') {
    for (const pattern of personalPatterns) {
      if (pattern.test(text)) {
        errors.push(`${relative}: contains a machine-specific path or account fragment`)
      }
    }
  }
}

if (errors.length > 0) {
  for (const error of errors) process.stderr.write(`- ${error}\n`)
  process.exit(1)
}
process.stdout.write(`docs check: ${files.length} text files, links and JSON valid\n`)
