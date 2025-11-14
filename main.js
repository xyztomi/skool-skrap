#!/usr/bin/env node

const { run } = require('./src/index')

run().catch(err => {
  console.error(err)
  process.exitCode = 1
})

