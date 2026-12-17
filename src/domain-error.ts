/**
 * A refusal thrown by a module's services. Each module extends it with its own class, so its guard recognises only its
 * own refusals. `name` is the name of that class.
 */
export abstract class DomainError<Code extends string> extends Error {
    readonly code: Code;

    constructor(code: Code) {
        super(code);
        this.name = new.target.name;
        this.code = code;
    }
}
