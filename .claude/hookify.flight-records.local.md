---
name: warn-flight-records
enabled: true
event: bash
pattern: golden:update|UPDATE_GOLDEN=1|--save-baseline
action: warn
---

**This re-records the flight checks or saves a new baseline.**

After this, the old flight results no longer show up as a change. Only go ahead if the user has seen the flight-check report in this session and agreed (CLAUDE.md, "Flight impact", rule 5).
