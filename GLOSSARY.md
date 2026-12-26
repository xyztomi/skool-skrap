# Personal course library

A personal collection of Skool course material saved for offline use.

## Language

**Profile**:
A named local identity for accessing Skool. Each profile has its own sign-in and remains available when that sign-in expires.
_Avoid_: Session, account

**Session**:
The signed-in state of a profile. A session can expire or be replaced by signing in again.
_Avoid_: Profile

**Download selection**:
The lessons chosen for offline viewing, whether selected individually, by section, or as a whole course.

**Download progress**:
The record of which selected lessons have finished downloading, which failed, and which remain. It is independent of what the learner has watched.
_Avoid_: Course progress, watch history

**Resume**:
Continue an interrupted download selection while skipping completed lessons.
