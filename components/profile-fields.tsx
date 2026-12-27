"use client";
import { useState } from "react";

export type Areas = Record<string, string[]>;
export type ProfileView = { diet: string; allergens: string[]; budget: number; city: string; address: string; email: string | null };

const DIETS = [["nonveg", "Everything"], ["eggetarian", "Veg + egg"], ["veg", "Vegetarian"], ["jain", "Jain"]];
const ALLERGENS = [["peanut", "Peanut"], ["tree_nut", "Tree nuts"], ["dairy", "Dairy"], ["gluten", "Gluten"], ["soy", "Soy"], ["egg", "Egg"], ["shellfish", "Shellfish"]];

/** Reads the fields below out of a submitted form, in the shape the API expects. */
export function readProfile(form: FormData) {
  const other = String(form.get("other_allergens") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return {
    diet: form.get("diet"), allergens: [...form.getAll("allergens"), ...other], budget: Number(form.get("budget")),
    city: form.get("city"), area: form.get("area"), address: form.get("address"),
  };
}

export function ProfileFields({ areas, value }: { areas: Areas; value?: ProfileView }) {
  const [city, setCity] = useState(value?.city ?? "Bengaluru");
  // Saved as "street, area, city": split it back for editing.
  const parts = value?.address.split(", ") ?? [];
  const area = parts.at(-2);
  const known = ALLERGENS.map(([id]) => id);
  return (
    <>
      <fieldset>
        <legend>What do you eat?</legend>
        <div className="chips">
          {DIETS.map(([id, label]) => (
            <label key={id}><input type="radio" name="diet" value={id} defaultChecked={(value?.diet ?? "nonveg") === id} /><span>{label}</span></label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Allergies</legend>
        <div className="chips">
          {ALLERGENS.map(([id, label]) => (
            <label key={id}><input type="checkbox" name="allergens" value={id} defaultChecked={value?.allergens.includes(id)} /><span>{label}</span></label>
          ))}
        </div>
        <label className="field">Anything else? <small>Separate with commas. We can only check these against dish names.</small>
          <input name="other_allergens" maxLength={120} defaultValue={value?.allergens.filter((a) => !known.includes(a)).join(", ")} />
        </label>
      </fieldset>
      <div className="row">
        <label className="field">City
          <select name="city" value={city} onChange={(e) => setCity(e.target.value)}>{Object.keys(areas).map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="field">Area
          <select name="area" key={city} defaultValue={areas[city].includes(area ?? "") ? area : areas[city][0]}>{areas[city].map((a) => <option key={a}>{a}</option>)}</select>
        </label>
      </div>
      <label className="field">Flat and street
        <input name="address" required maxLength={150} autoComplete="street-address" defaultValue={parts.slice(0, -2).join(", ")} />
      </label>
      <label className="field">Usual budget per order (₹)
        <input name="budget" type="number" min={50} max={100000} required defaultValue={value?.budget ?? 500} />
      </label>
    </>
  );
}
