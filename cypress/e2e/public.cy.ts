describe("public Rally experience", () => {
  it("shows the booking homepage", () => {
    cy.visit("/");
    cy.get("h1").should("contain.text", "Find a court.");
    cy.contains("Cordova, Cebu").should("be.visible");
  });

  it("lets visitors browse court photos in the enlarged carousel", function () {
    cy.visit("/");
    cy.get("body").then($body => {
      const $photos = $body.find('button[aria-label^="View photo"]');
      // The gallery is shown once a venue has been published in Supabase.
      if (!$photos.length) this.skip();
      cy.wrap($photos.first()).click();
      cy.get('dialog[aria-label="Court photo gallery"]').should("be.visible");
      cy.get('dialog img').should("be.visible");
      cy.get('button[aria-label="Next photo"]').click();
      cy.get('dialog').should("contain.text", "2 / 3");
      cy.get('button[aria-label="Previous photo"]').click();
      cy.get('dialog').should("contain.text", "1 / 3");
      cy.get('button[aria-label="Close gallery"]').click();
      cy.get('dialog[aria-label="Court photo gallery"]').should("not.be.visible");
    });
  });

  it("redirects visitors who open bookings to sign in", () => {
    cy.visit("/bookings");
    cy.location("pathname").should("eq", "/signin");
    cy.location("search").should("contain", "next=%2Fbookings");
    cy.get('input[type="email"]').should("have.attr", "required");
    cy.get('input[type="password"]').should("have.attr", "required");
  });
});
