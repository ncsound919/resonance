"""Enumerate Pianoteq's host-visible VST3 surface.

This is metadata the plugin publishes to any VST3 host (the same list REAPER,
Ardour, or any DAW sees). No binary inspection, no decompilation.
"""
import json
import dawdreamer as daw

VST3 = r"C:\Program Files\Common Files\VST3\Pianoteq 9\Pianoteq 9.vst3"

engine = daw.RenderEngine(48000, 512)
plugin = engine.make_plugin_processor("pianoteq", VST3)

size = plugin.get_plugin_parameter_size()
desc = plugin.get_plugin_parameters_description()

info = {
    "name": plugin.get_name(),
    "param_count": size,
    "patch_keys": None,
    "parameters": [],
}

try:
    patch = plugin.get_patch()
    info["patch_keys"] = list(patch.keys())[:520]
except Exception as exc:
    info["patch_error"] = str(exc)

for p in desc:
    info["parameters"].append(
        {
            "index": p.get("index"),
            "name": p.get("name"),
            "value": p.get("value", p.get("default")),
            "text": p.get("text", ""),
            "label": p.get("label", ""),
        }
    )

with open("tools/out/pianoteq_surface.json", "w", encoding="utf-8") as f:
    json.dump(info, f, indent=2)

print("name:", info["name"])
print("parameters:", info["param_count"], "described:", len(info["parameters"]))
print("patch keys sample:", info["patch_keys"][:20] if info["patch_keys"] else info.get("patch_error"))
for p in info["parameters"][:80]:
    print(f'{str(p["index"]):>4}  {p["name"]}')
