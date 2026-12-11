// Every Supabase auth call is intercepted, so no account is read or written.
const failure = { statusCode: 400, body: { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" } };

function fillCredentials() {
  cy.get('input[type="email"]').type("player@example.test");
  cy.get('input[type="password"]').type("not-a-real-password");
}

describe("sign-in accessibility", () => {
  beforeEach(() => {
    cy.intercept("**/auth/v1/**", { statusCode: 500, body: {} });
  });

  it("describes the password rule and hides decorative text from names", () => {
    cy.visit("/signin");
    cy.get('input[type="password"]').invoke("attr", "aria-describedby").then(id => {
      cy.get(`[id="${id}"]`).should("have.text", "At least 8 characters").and("have.attr", "aria-hidden", "true");
    });
    cy.contains("label span", "*").should("have.attr", "aria-hidden", "true");
    cy.get('main a[href="/"] span').first().should("have.text", "R").and("have.attr", "aria-hidden", "true");
  });

  it("keeps focus on the submit button and ignores repeat submissions", () => {
    let requests = 0;
    cy.intercept("POST", "**/auth/v1/token*", request => {
      requests += 1;
      request.reply({ ...failure, delay: 1500 });
    }).as("token");
    cy.visit("/signin");
    fillCredentials();
    cy.get('button[type="submit"]').focus().then($button => {
      $button[0].click();
      $button[0].click();
      $button[0].click();
    });
    cy.get('button[type="submit"]').should("have.attr", "aria-disabled", "true").and("have.focus").click();
    cy.get('input[type="password"]').type("{enter}");
    cy.get('button[type="submit"]').focus();
    cy.wait("@token");
    cy.get('[role="alert"]').should("contain.text", "Invalid login credentials");
    cy.get('button[type="submit"]').should("have.attr", "aria-disabled", "false").and("have.focus");
    cy.then(() => expect(requests).to.eq(1));

    // The lock is released, so a retry is sent.
    cy.get('button[type="submit"]').click();
    cy.wait("@token");
    cy.then(() => expect(requests).to.eq(2));
  });

  it("announces the sign-up notice in a status region that already exists", () => {
    cy.intercept("POST", "**/auth/v1/signup*", { statusCode: 200, body: { id: "00000000-0000-0000-0000-000000000000", email: "player@example.test" } });
    cy.visit("/signin?mode=signup");
    cy.get('form [role="status"]').should("be.empty").then($status => {
      cy.get('input[autocomplete="name"]').type("Test Player");
      fillCredentials();
      cy.get('button[type="submit"]').click();
      cy.get('form [role="status"]').should("contain.text", "Check your email").then($after => {
        expect($after[0]).to.eq($status[0]);
      });
    });
  });
});
