# Vendored HMI surveys

The HTML questionnaires in this folder come from the **hmisurveys** project by
Clark Borst (Delft University of Technology, Control & Simulation), available at
<https://github.com/clarkborst/hmisurveys> (also <https://github.com/AI4REALNET/hmisurveys>);
the AI4REALNET questionnaires are by Kostiantyn Kucher and Clark Borst. They are licensed
under **MPL-2.0**, like the rest of InteractiveAI (see `LICENSE` at the repository root), as
confirmed by their authors on 2026-12-09. Each file starts with its license header.

If you use or adapt these questionnaires in research, cite: Borst, C. (2025). *Modular
Open-Source Survey Framework for Human–Machine Interaction Research.* Delft University of
Technology. <https://doi.org/10.5281/zenodo.17495928>

Only the files used by the chain are vendored:

| File | Origin in hmisurveys |
| --- | --- |
| `surveychainer.html` | `html/surveychainer.html` |
| `understanding/understanding.html` | `html/understanding/understanding.html` |
| `experience/ueq_short.html` | `html/experience/ueq_short.html` |
| `acceptance/vanderlaan.html` | `html/acceptance/vanderlaan.html` |
| `workload/mch.html` | `html/workload/mch.html` |

The PowerGrid chain - the AI4REALNET power grid evaluation, in French - comes
from the `ai4realnet` branch of the fork
<https://github.com/clarkborst/hmisurveys> (commit `7382f3b`, 2026-10-07), where
`html/ai4realnet/ai4realnet-user-studies/power-grid-evaluation-fr.html` chains
these questionnaires. They are copied unmodified, with the same paths (they
already post to `window.parent`); the chain itself is declared in
`surveychainer.html` rather than vendoring that second chainer.

`agreement-score-power-grid-fr.html` is a later version than that commit,
received from the authors by email (2026-10-26): one statement shown at first
instead of three, and an optional comment field.

The same chain in English - the questionnaires of
`html/ai4realnet/ai4realnet-user-studies/power-grid-evaluation.html`, branch
`ai4realnet`, commit `a84b4cd` (2026-10-21) - sits next to the French files,
under the same names without `-fr`. The operator picks the language before the
survey starts (see `CHAINS.PowerGrid` in `surveychainer.html`).
`agreement-score-power-grid.html` carries the three changes of the French
email version (one statement at first, an optional "Comment (optional):"
field, which validation lets through empty), so both languages ask the same.

| File | Origin in clarkborst/hmisurveys (`ai4realnet`) |
| --- | --- |
| `ai4realnet/ai-acceptability-trust-trustworthiness/atai.html` | `html/ai4realnet/ai-acceptability-trust-trustworthiness/atai.html` |
| `ai4realnet/ai-acceptability-trust-trustworthiness/agreement-score-power-grid.html` | `html/ai4realnet/ai-acceptability-trust-trustworthiness/agreement-score-power-grid.html` (modified, see above) |
| `ai4realnet/social-technical-decision-quality/significance-human-revisions-power-grid.html` | `html/ai4realnet/social-technical-decision-quality/significance-human-revisions-power-grid.html` |
| `ai4realnet/social-technical-decision-quality/perceived-decision-novelty-power-grid.html` | `html/ai4realnet/social-technical-decision-quality/perceived-decision-novelty-power-grid.html` |
| `ai4realnet/long-term-consequences/reflection-on-operator-deskilling-power-grid.html` | `html/ai4realnet/long-term-consequences/reflection-on-operator-deskilling-power-grid.html` |
| `ai4realnet/long-term-consequences/predicted-long-term-adoption.html` | `html/ai4realnet/long-term-consequences/predicted-long-term-adoption.html` |

| File | Origin in clarkborst/hmisurveys (`ai4realnet`) |
| --- | --- |
| `ai4realnet/ai-acceptability-trust-trustworthiness/atai-fr.html` | `html/ai4realnet/ai-acceptability-trust-trustworthiness/atai-fr.html` |
| `ai4realnet/ai-acceptability-trust-trustworthiness/agreement-score-power-grid-fr.html` | `html/ai4realnet/ai-acceptability-trust-trustworthiness/agreement-score-power-grid-fr.html` |
| `ai4realnet/social-technical-decision-quality/significance-human-revisions-power-grid-fr.html` | `html/ai4realnet/social-technical-decision-quality/significance-human-revisions-power-grid-fr.html` |
| `ai4realnet/social-technical-decision-quality/perceived-decision-novelty-power-grid-fr.html` | `html/ai4realnet/social-technical-decision-quality/perceived-decision-novelty-power-grid-fr.html` |
| `ai4realnet/long-term-consequences/reflection-on-operator-deskilling-power-grid-fr.html` | `html/ai4realnet/long-term-consequences/reflection-on-operator-deskilling-power-grid-fr.html` |
| `ai4realnet/long-term-consequences/predicted-long-term-adoption-fr.html` | `html/ai4realnet/long-term-consequences/predicted-long-term-adoption-fr.html` |

## Modifications

Made so the chain can be embedded in InteractiveAI, and kept as small as
possible so an upstream update stays easy to re-apply:

1. **Every questionnaire** posts its answers to `window.parent` instead of
   `window.top`. The chainer is itself inside an InteractiveAI iframe, so
   `window.top` is the application shell and the chainer would never see the
   answers.
2. **`surveychainer.html`** reads `?participant=` and `?condition=` from its
   URL. When both are present the Participant/Condition form is prefilled and
   hidden — InteractiveAI passes the trace session id and the use case, so the
   operator only presses *Start*. Without them the chainer behaves as before and
   asks for both.
3. **`surveychainer.html`** selects its questionnaires from `CHAINS[condition]`,
   falling back to `DEFAULT_CHAIN`, so a use case can get its own chain.
4. **`surveychainer.html`** lays its page out with flexbox so it fills the frame
   it is given instead of assuming a full browser window (`height: 80vh`).
5. **`surveychainer.html`** shows its own texts (title, buttons, progress) in
   the language of the chain (`TEXT`; the French wording is that of
   `power-grid-evaluation-fr.html`). A chain given per language
   (`{ fr: [...], en: [...] }`) first asks the operator to pick one, and the
   language is recorded with the answers (`participantData.language`).
6. **`surveychainer.html`** has a `Railway` chain in German, English and French
   (`TEXT.de` added). Its only questionnaire, `railway/reflection.html` (the
   Railway dispatcher experiment's reflection questions, language from `?lang=`),
   is not from hmisurveys: it is InteractiveAI's own page, and only follows the
   questionnaires' protocol (answers posted to `window.parent`).
7. **Every file** starts with an MPL-2.0 license header naming its authors.
