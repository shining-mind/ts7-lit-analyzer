## ADDED Requirements

### Requirement: Property features without a local component import

The extension SHALL provide current core property completions and hover for a uniquely known component in the document's project even if the template file does not import it. These features MUST NOT imply that the component is registered at runtime.

#### Scenario: Another project root supplies the registration

- **WHEN** an unopened root registers a component and the only open consumer imports Lit but has no import path to the registration
- **THEN** completion on an unfinished `.readO` offers `readOnly` with the exact prefix replacement range
- **AND** hovering the complete property in the same project shows its checker type over the original name

#### Scenario: A registration disappears

- **WHEN** an unsaved change removes the only registration and the editor observes the updated project
- **THEN** the extension supplies neither the old completion nor the old hover
- **AND** restoring the registration restores the features without adding an import to the consumer
