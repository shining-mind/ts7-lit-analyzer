# Spec Delta

## MODIFIED Requirements

### Requirement: Listener callability

Event bindings SHALL accept functions (including the global `Function` type and aliases of it), objects with callable `handleEvent` and Lit removal values. The core SHALL test every relevant union branch. Event documentation MUST NOT establish callback inference, parameter compatibility or `CustomEvent.detail` checking.

#### Scenario: Independent event name and handler

- **WHEN** a documented event is bound to a function, a callable listener object or a union of either with null
- **THEN** callability succeeds without asserting a contextual payload type
- **AND** a numeric branch yields `no-noncallable-event-binding` on the event name, an erroneous method type remains incomplete and missing event metadata does not block the listener check

#### Scenario: Broad and non-callable listeners

- **WHEN** a template binds the global `Function`, a type alias of it, a nullable broad listener, an explicit function, a callable listener object and a number
- **THEN** only the number yields `no-noncallable-event-binding`, an error on the original event name excluding `@` in default and strict CLI reports
- **AND** a union of `Function` with a number still fails, and disabling the rule removes its findings without replacement diagnostics
- **AND** accepting a broad callback establishes no payload or parameter compatibility

#### Scenario: Changing the handler in an open file

- **WHEN** an unsaved edit changes the annotation of an accepted global `Function` listener to `number` and a later edit restores it
- **THEN** the editor adds the listener error at the affected name and clears it on repair while retaining a separate numeric listener error
