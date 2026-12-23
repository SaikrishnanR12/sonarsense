# SonarSense

**Plan an underwater robot's sonar survey with a team of AI agents.**

Live site: https://saikrishnanr12.github.io/sonarsense/

A sonar survey can fail before the boat leaves. The frequency is too high to reach the seabed, the strips are too far apart, or the battery runs out halfway. SonarSense lets a student, a small research team or a robotics club say what they need to find, and get a survey plan that is checked and tested.

It is an [open agentic website](https://github.com/cognizant-ai-labs/agentic-web): the agents run in the visitor's browser, work the page through its own functions, and can be called by other agentic websites.

![The AUV-01 survey vehicle and its sonar fan, rendered in Blender](assets/auv-01.jpg)

## What it does

- **Plans.** Ask for a survey in plain words. The agents search 576 combinations of frequency, height and speed, and set the best one that passes every check.
- **Uses today's sea.** It loads the current surface temperature, waves, current and wind for a real place from Open-Meteo.
- **Tests.** A simulation adds position drift, shows the gaps on the chart, and counts how many test objects the sonar found.
- **Explains.** It says why a higher frequency is not always better, with numbers.
- **Stops you.** Eight checks cover sonar, detail, battery, depth, height, no-go zones, current and waves.
- **Works without AI.** Every button works with no key. "See it work without AI" runs the whole flow.

## The agents

| Agent | Job | Can change |
| --- | --- | --- |
| `mission_lead` | Talks to the visitor, sets up and tests plans | The plan. Every change can be undone |
| `acoustics_advisor` | Explains the sonar physics | Nothing |
| `safety_officer` | Reviews the plan independently | Records an approval, only after the visitor confirms it |

The agent that makes the plan cannot approve it. The site itself also refuses an approval if a check fails, if the plan was not simulated, or if the plan changed after it was read.

## Call it from another agentic website

Add this to an agent's `tools`, and `https://saikrishnanr12.github.io` to `allowed_peers`:

```
https://saikrishnanr12.github.io/sonarsense/sonarsense
```

Any site can use two read-only calculators, `compare_sonar_frequencies` and `find_best_survey_plans`. They cannot see or change a visitor's plan here.

`js/acoustics.js` has no dependencies, so it also works on its own in any JavaScript project.

## Where the numbers come from

| Quantity | Source |
| --- | --- |
| Speed of sound | Mackenzie (1981), nine-term equation |
| Absorption | Ainslie and McColm (1998) |
| Noise | Coates' approximation of wind noise, plus thermal noise |
| Seabed echo | Lambert's law with -27 dB, over the ensonified area |

The tests compare the first three with the Python model in PROMETHEON, the author's earlier project.

**Limits.** The chart is a practice area, not a real place. The sonar and vehicle figures are typical assumed values. Sound travels in straight lines, and one temperature stands for the whole water column. Do not use SonarSense for navigation or real dives.

## New for this challenge

SonarSense was built in December 2026. The website, planner, simulation, agents and tests are new. Two things come from PROMETHEON: the acoustics formulas, rewritten from Python to JavaScript, and the AUV-01 vehicle model, made in Blender in December 2026.

## Run and test it

Needs Node.js 22 or newer. There is nothing to install.

```shell
npm test
git clone https://github.com/cognizant-ai-labs/agentic-web ../agentic-web
node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs . --port 8090
node ../agentic-web/conformance/check_site.mjs http://localhost:8090/ --local-site
```

After changing `sonarsense.hocon` or `agent-manifest.json`, build again:

```shell
node ../agentic-web/skills/agentify-website/scripts/build_network.mjs sonarsense.hocon --manifest agent-manifest.json
```

## Privacy

Your messages and the plan go to the AI provider you choose. Your key stays in your browser. Loading the live sea sends only a position to Open-Meteo.

## Credits

- Agent runtime in `runtime/`: Cognizant AI Lab, Apache 2.0, used unchanged.
- `vendor/three/`: three.js, MIT. Import paths were edited.
- `fonts/`: Barlow, SIL Open Font License.
- Sea and weather data: [Open-Meteo](https://open-meteo.com/), CC BY 4.0.
- Built with help from AI tools: Claude Code for the build, Codex for a code review, and NVIDIA Nemotron for live tests of the agents.
