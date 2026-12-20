# Vexorium — sound credits

All sounds in this folder are real recordings (no synthesis) from free libraries whose licenses allow
use in a commercial game. They were trimmed, converted to mono AAC (.m4a) and level-normalized
(the menu music track stays stereo). Horn, police siren, wanted stinger, eating crunch and tire skid
are still synthesized in `www/js/audio.js`, because no CC0 / CC-BY recording of them was available.

## CC BY 4.0: attribution required

**"Oculus Audio Pack 01" by Oculus VR, LLC**
(https://developers.meta.com/vr/downloads/package/oculus-audio-pack-1/), licensed under CC BY 4.0
(https://creativecommons.org/licenses/by/4.0/). Taken from the Meta Open Sound repository
(https://github.com/facebookincubator/Meta-open-sound, `corpora/oculus-audio-pack`), where the files are
renamed to the UCS naming convention and the OGG previews are transcoded from the original WAVs.
Changes made here: trimmed, mixed down to mono, normalized, re-encoded to AAC, and the loops crossfaded.

| File(s) | Original |
| --- | --- |
| step_walk_1..5 | FEETHmn_ShoeConcreteWalk_OS_01..05 |
| step_run_1..5 | FEETHmn_ShoeConcreteRun_OS_01..05 |
| punch_1..4 | FGHTImpt_PunchRegular_OS_01..04 |
| punch_hard_1..2 | FGHTImpt_PunchHarder_OS_01..02 |
| swing_1..3, swing_4 | WHSH_WhooshSmall_OS_01..03, WHSH_WhooshMedium_OS_01 |
| shell_1..2 | BLLTShel_ShellCasingConcrete_OS_01..02 |
| car_door_open, car_door_close | VEHDoor_CarDoorOpen_OS_01, VEHDoor_CarDoorClose_OS_01 |
| car_start | VEHCar_CarStartRunStop_OS_01 (first 2.3 s) |
| engine_idle, engine_high | VEHCar_CarEngineSlow_LOOP_01, VEHCar_CarEngineHigh_LOOP_01 |
| lock | MECHLock_DoorLockKey_OS_01 |
| crash_1 | METLImpt_MetalHitSurface_OS_01 |
| glass | GLASBrk_GlassBottleBreak_OS_01 |
| msg, phone, checkpoint | UIAlert_Notification_OS_04, _01, _03 |
| coin_drop | OBJCoin_CoinDrop_OS_01 |
| levelup | MUSCStngr_LevelUpOrchestral_OS_01 |
| amb_city | AMBUrbn_CityAmerican_LOOP_01 (first 48 s) |
| amb_night | AMBForst_Night_LOOP_01 (first 30 s) |

## CC BY 3.0: attribution required

**music_menu**: "Car Theft 101 (Looping)" by Eric Matyas, www.soundimage.org
(https://opengameart.org/content/car-theft-101-looping), licensed under CC BY 3.0
(https://creativecommons.org/licenses/by/3.0/). Re-encoded to AAC. Taken from the OpenGameArt mirror at
https://github.com/sigco3111/assets-audio (`car-theft-101-looping/`).

## CC0 1.0: public domain (credit not required, listed for reference)

- **Kenney** (www.kenney.nl), CC0:
  - "Impact Sounds": `crash_2` (impact_metal_heavy_000), `mine_1..3` (impact_mining_000..002).
    From https://github.com/Boyquotes/kenney-impact-sounds-for-godot
  - "Interface Sounds": `click_1..2` (click_001..002), `open` (maximize_006), `error` (error_006),
    `confirm` (confirmation_002). From https://github.com/Calinou/kenney-interface-sounds
  - "RPG Audio": `coins_1..2` (handle_coins, handle_coins_2).
    From https://github.com/Boyquotes/kenney-rpg-audio-for-godot
- **Superpowers asset packs** by Pixel-boy / Sparklin Labs (http://superpowers-html5.com/), CC0, "western-fps-2d":
  `shot_pistol_1` (gun-5), `shot_rifle_1..2` (gun-1, gun-3), `shot_shotgun_1..2` (gun-4, gun-2),
  `reload` (reload), `empty` (no-ammo). Taken from https://github.com/EternityForest/Free-SFX (`Superpowers/`),
  originally https://github.com/sparklinlabs/superpowers-asset-packs.
- **rubberduck** (opengameart.org/users/rubberduck), CC0, "Bang" pack: `shot_pistol_2..3` (shot_01, shot_02),
  `shot_smg_1` (shot_03). Taken from https://github.com/EternityForest/Free-SFX (`rubberduck/Bang/`).
