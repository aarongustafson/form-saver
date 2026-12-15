# Web Components Best Practices

<!-- native-attribute-guidance:start f993ea9cba69b3bd285b0896205c9c6c41228cca -->

## Native attribute provenance

Document a native attribute in the Custom Elements Manifest only when the
component implementation gives it a specific behavioral role. Do not inventory
every global HTML attribute or document `lang` merely because an element has
that attribute. Translation objects and properties are component APIs in their
own right and should be documented independently.

Use the standard `Attribute.inheritedFrom` metadata to identify the native
interface that defines the attribute. For example, a component that consults
`lang` for component-owned dictionary selection can describe that behavior as:

<!-- prettier-ignore -->
```json
{
  "name": "lang",
  "type": {
    "text": "string"
  },
  "inheritedFrom": {
    "name": "HTMLElement",
    "package": "global:"
  },
  "description": "Controls the component's translation dictionary. When set, it checks exact language-region entries before language-only entries; if no entry matches, it falls back to the component default. Invalid or unsupported values use the configured fallback and refresh when the attribute or inherited lookup changes."
}
```

This example is illustrative, not a generic `lang` contract. Preserve each
component's real precedence and fallback rules. Describe defaults, invalid-value
handling, inheritance or lookup behavior, and whether mutation, connection,
and DOM changes trigger an update. `inheritedFrom` records the defining native
API, while DOM inheritance of `lang` or `dir` is a separate runtime lookup.

Do not imply that different language behaviors are interchangeable:

- `lang` for plural selection can affect one numeric format or count.
- `lang` for dictionary selection can choose translated strings.
- An automatic translation API can operate independently of `lang`.

Apply the same rule to other native attributes only when they affect behavior,
and identify the correct defining interface. A member inherited by a component
class is not necessarily overridden; review class-member provenance separately
when an accessor is customized.

Keep the manifest framework-neutral.

Keep source/JSDoc comments, public declarations, README documentation, demos,
and `custom-elements.json` synchronized. When metadata changes, add a focused
contract test for the relevant behavior rather than adding a broad native
attribute inventory or weakening existing assertions.

<!-- native-attribute-guidance:end -->
