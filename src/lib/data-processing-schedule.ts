// The Data Processing Schedule for photographer customers (draft prepared on the owner's instruction of
// 22 December 2026; he approves the wording before it is published). A string is a paragraph (**bold** marks
// emphasis and sub-headings), an array is a bulleted list, a table is a two-column schedule.
import type { PolicySection } from './policy-blocks';

export const dpsUpdated = "22 December 2026";

export const dpsSections: readonly PolicySection[] = [
  { title: "Introduction and Status", blocks: [
    "This Data Processing Schedule applies where ORVELL Studio processes personal data on behalf of a customer who is a professional photographer, photography studio or other business (the \"Photographer\") in order to provide wedding photography post-production services.",
    "It forms part of the Terms & Conditions between ORVELL Studio and the Photographer. Acceptance for an order must be recorded through our checkout acceptance mechanism, identifying the versions of the Terms & Conditions, Privacy Policy and this Schedule accepted for that order. An order or payment alone is not a record of acceptance of this Schedule.",
    "This Schedule does not apply to individuals and couples who purchase our services directly for their own photographs. Our Privacy Policy explains how we handle their information.",
    "In this Schedule, \"ORVELL Studio\", \"we\", \"us\" and \"our\" mean Tow Islam trading as ORVELL Studio. \"Data protection law\" means the UK GDPR, the Data Protection Act 2018 and any other data protection law that applies to the processing. \"Controller\", \"processor\", \"personal data\", \"processing\", \"data subject\" and \"personal data breach\" have the meanings given in data protection law.",
    "\"Photographer Personal Data\" means the personal data contained in the photographs, files and project information that the Photographer submits to us for an order.",
    "If this Schedule and the Terms & Conditions conflict about the processing of Photographer Personal Data, this Schedule takes priority.",
  ] },
  { title: "Roles of the Parties", blocks: [
    "The roles of the parties depend on the processing concerned. They are not the same in every customer relationship.",
    "Where the Photographer decides why and how its clients' photographs are processed, the Photographer is the controller of the Photographer Personal Data and ORVELL Studio is its processor.",
    "Where the Photographer itself acts as a processor for another controller, such as another photography business, ORVELL Studio acts as a sub-processor. The Photographer confirms that it is authorised by that controller to engage ORVELL Studio and to give the instructions in this Schedule.",
    "ORVELL Studio acts as a controller, not a processor, for the information it uses to run its own business, such as the Photographer's contact, account, order, payment and accounting records and its communications with the Photographer. Our Privacy Policy applies to that information.",
    "If the Photographer believes that the roles described here do not reflect its circumstances, it should contact us before placing an order.",
  ] },
  { title: "Details of the Processing", blocks: [
    { head: ['Item', 'Details'], rows: [
      ['Subject matter', 'The wedding photography post-production services ordered by the Photographer under the Terms & Conditions.'],
      ['Duration', 'From the time we receive the Photographer\'s files until the Photographer Personal Data is deleted or returned as described in this Schedule.'],
      ['Nature', 'Receiving, storing, organising, culling, assessing, editing, colour correcting, quality checking and delivering photographs, AI-assisted processing where it is authorised, and deleting files at the end of the retention period.'],
      ['Purpose', 'Providing the services ordered, carrying out corrections, giving customer support for the order and meeting legal obligations that apply to the processing.'],
    ] },
  ] },
  { title: "Categories of Personal Data and Data Subjects", blocks: [
    "**Data subjects**",
    ["The couple whose wedding has been photographed.", "Wedding guests, family members and friends, who may include children.", "Suppliers, venue staff and other people who appear in the photographs.", "The Photographer's clients named in project information."],
    "**Personal data**",
    ["Images of identifiable people.", "Information that the photographs show or suggest about those people, such as the event, its date and its location.", "Information stored within image files, such as capture dates and times and camera details.", "Project information supplied with the order, such as the wedding date, project name, editing style preferences and editing instructions."],
    "**Special category information**",
    "Wedding photographs may incidentally show information such as a person's religious beliefs, ethnic origin or health. ORVELL Studio does not process photographs in order to identify individuals or to infer this kind of information about them.",
  ] },
  { title: "Processing Instructions", blocks: [
    "ORVELL Studio will process Photographer Personal Data only on the Photographer's documented instructions, unless the law requires otherwise. If the law requires other processing, we will tell the Photographer before carrying it out, unless the law prevents us from doing so.",
    "The Photographer's documented instructions are:",
    ["The Terms & Conditions and this Schedule.", "The order placed and the package selected.", "The project information, editing style preferences and editing instructions submitted with the order.", "Any further written instructions that the Photographer gives and ORVELL Studio accepts."],
    "An instruction to use AI-assisted technology, including Claude provided by Anthropic, takes effect for an order only where acceptance of the current versions of the Terms & Conditions, Privacy Policy and this Schedule has been recorded for that order through our checkout acceptance mechanism and there is no active AI-processing objection for that order. The record identifies the order and customer, the order type, the accepted document versions and the acceptance time, using the checkout facts held by Stripe. Missing, incomplete or non-current acceptance, or the absence of an objection alone, does not authorise Anthropic processing. Withdrawing an objection does not, on its own, authorise it.",
    "Recorded acceptance is a contractual authorisation requirement, not consent under data protection law and not, by itself, a lawful basis for processing personal data. The controller must establish the lawful basis and any additional legal conditions, and applicable provider contracts and international-transfer requirements must be satisfied before Photographer Personal Data is sent to Anthropic. Further project instructions do not override these requirements.",
    "We will tell the Photographer if, in our opinion, an instruction breaches data protection law.",
    "We will not use Photographer Personal Data for our own marketing, advertising or portfolio purposes without the appropriate permission.",
  ] },
  { title: "The Photographer's Responsibilities", blocks: [
    "The Photographer is responsible for:",
    ["Having a lawful basis, and any permissions it needs, to submit the photographs to ORVELL Studio for the services described in this Schedule, including AI-assisted processing.", "Giving its own clients and other data subjects the information that data protection law requires, including information about the use of ORVELL Studio and the sub-processors named in this Schedule.", "Making sure that its instructions comply with data protection law.", "Keeping its own backup copies of all original photographs."],
  ] },
  { title: "Confidentiality", blocks: [
    "ORVELL Studio will keep Photographer Personal Data confidential.",
    "We will make sure that anyone we authorise to process Photographer Personal Data is under an appropriate obligation of confidentiality.",
  ] },
  { title: "Security", blocks: [
    "ORVELL Studio will maintain technical and organisational measures that are appropriate to the risk of the processing, to protect Photographer Personal Data against unauthorised or unlawful processing and against accidental loss, destruction, damage, alteration or disclosure.",
    "These measures include access controls, secure account management, the use of secure file-transfer services for receiving and delivering photographs, limited retention periods and human approval of every gallery before delivery.",
    "No online system or electronic transfer can be guaranteed to be completely secure.",
  ] },
  { title: "AI-Assisted Processing", blocks: [
    "ORVELL Studio uses AI-assisted technology, including Claude provided by Anthropic, to assist with photo culling, image assessment, selection recommendations and other relevant tasks within its editing workflow.",
    "The following safeguards apply:",
    ["Original RAW files are not sent to Anthropic through our production workflow.", "Where AI-assisted processing is used, it works from JPEG copies of the photographs together with relevant project information.", "We use an external AI provider for an order only where acceptance of the current versions of the Terms & Conditions, the Privacy Policy and this Schedule has been recorded for that order.", "AI-assisted technology does not approve a final gallery or authorise its delivery. Every gallery is checked and approved by the owner of ORVELL Studio before delivery."],
    "The Photographer may object to AI-assisted processing of an order at any time before editing finishes, through its ORVELL Studio account or by contacting us at hello@orvellstudio.com. Where the Photographer objects, we will carry out the order without sending its photographs to an external AI provider.",
    "An objection applies from the time we receive it and cannot reverse processing that has already taken place. Withdrawing an objection does not, on its own, authorise AI-assisted processing.",
  ] },
  { title: "Sub-Processors", blocks: [
    "The Photographer's recorded acceptance of this Schedule gives ORVELL Studio general contractual authorisation to engage the listed sub-processors to help provide the services, subject to the order-level AI authorisation requirements and the other requirements of this Schedule. It does not establish a lawful basis or confirm that provider contracts or transfer safeguards have been verified.",
    "The providers identified for the following sub-processor roles are:",
    { head: ['Sub-processor', 'What it does', 'Information involved'], rows: [
      ['MASV', 'Secure file transfer: receiving original photographs and delivering completed galleries.', 'Photographs and project information submitted with the upload.'],
      ['Anthropic', 'AI-assisted post-production support (Claude), only where it is authorised for the order.', 'JPEG copies of photographs and relevant project information.'],
      ['Lovable Cloud and its underlying infrastructure providers', 'Website hosting and order administration.', 'Order and project information. Photographs are not stored on the website.'],
    ] },
    "ORVELL Studio uses Anthropic's commercial API service directly, under Anthropic's Commercial Terms of Service, which incorporate Anthropic's Data Processing Addendum. Under those published terms, the contracting entity for customers in the United Kingdom is Anthropic Ireland, Limited. We do not send Photographer Personal Data to Anthropic until we have confirmed that these terms apply to our account and have completed our assessment of the international transfer described in this Schedule.",
    "We will tell the Photographer about any intended addition or replacement of a sub-processor by publishing an updated version of this Schedule or by email, giving reasonable notice before the change takes effect. The Photographer may object to the change on reasonable data protection grounds by contacting us. If the objection cannot be resolved, the Photographer may choose not to place further orders, and any existing order will be dealt with under the Refund & Cancellation Policy.",
    "Before a sub-processor processes Photographer Personal Data on our behalf, we must put in place a written contract imposing the data protection obligations required for that processing. This is a requirement, not a statement that every provider arrangement has already been verified. ORVELL Studio remains responsible to the Photographer for its sub-processors' performance of those obligations, as data protection law requires.",
  ] },
  { title: "International Transfers", blocks: [
    "Some sub-processors may process or store Photographer Personal Data outside the United Kingdom.",
    "ORVELL Studio will transfer Photographer Personal Data outside the United Kingdom only where a transfer mechanism or safeguard recognised by UK data protection law is in place. Depending on the sub-processor and the destination, this may be an applicable adequacy regulation or an appropriate safeguard, such as approved contractual protections.",
    "Our Anthropic workspace is located in the United States, and requests may be processed in other countries where Anthropic or its sub-processors operate. Anthropic's Data Processing Addendum incorporates standard contractual clauses, and the UK addendum to them, for transfers that require them. We send Photographer Personal Data to Anthropic only after we have completed our own assessment of that transfer; acceptance of this Schedule does not replace that requirement.",
    "The Photographer authorises transfers made on this basis. We will provide further information about relevant transfers and safeguards on request.",
  ] },
  { title: "Personal Data Breaches", blocks: [
    "ORVELL Studio will notify the Photographer without undue delay after becoming aware of a personal data breach affecting Photographer Personal Data.",
    "We will give the Photographer the information we have about the breach, including its nature, the data and people likely to be affected and the steps we have taken or propose to take, and we will add to that information as more becomes known.",
    "We will take reasonable steps to contain and investigate the breach and will give the Photographer reasonable help in meeting its own obligations to notify the Information Commissioner's Office and the people affected.",
    "A notification under this section is not an admission of fault or liability.",
  ] },
  { title: "Assistance with Requests and Regulatory Obligations", blocks: [
    "If ORVELL Studio receives a request from a data subject about Photographer Personal Data, we will pass it to the Photographer without undue delay and will not respond to it ourselves, other than to acknowledge it and direct the person to the Photographer, unless the Photographer instructs us otherwise or the law requires us to respond.",
    "Taking into account the nature of the processing and the information available to us, we will give the Photographer reasonable help with:",
    ["Responding to data subjects who exercise their rights.", "Keeping the processing secure.", "Notifying personal data breaches.", "Carrying out data protection impact assessments and consulting the Information Commissioner's Office, where required."],
    "Where the help requested goes significantly beyond what is reasonably needed for the services, we may ask the Photographer to meet our reasonable costs, which we will agree in advance.",
  ] },
  { title: "Retention, Return and Deletion", blocks: [
    "Delivery of the completed gallery returns the edited photographs to the Photographer. The Photographer keeps its own original files and is responsible for its own backups.",
    "After final gallery delivery, ORVELL Studio keeps RAW wedding files and edited photographs for 14 days, or for a longer period where a paid storage extension has been agreed. After that period we delete the relevant project files from our active working storage.",
    "Copies held in MASV transfer packages, in temporary backups or by sub-processors may remain for a limited further period under the arrangements described in our Privacy Policy. For this reason, we do not promise that every copy of a file is permanently deleted exactly 14 days after delivery.",
    "Anthropic keeps information sent through its API for its own retention period. Under its published retention arrangements for API customers and the settings of our account, inputs and outputs are deleted from Anthropic's systems within 30 days, except where Anthropic keeps them for longer to enforce its usage policy or to comply with the law. This period is separate from our 14-day period and can run beyond it.",
    "The Photographer may ask us in writing to delete Photographer Personal Data earlier, and we will do so where this is reasonably possible.",
    "We may keep Photographer Personal Data for longer only where the law requires it, and will continue to protect it for as long as it is kept.",
  ] },
  { title: "Audit and Compliance", blocks: [
    "ORVELL Studio will make available to the Photographer, on request, the information reasonably needed to show that it complies with this Schedule and with its obligations as a processor under data protection law.",
    "We will allow for and contribute to audits, including inspections, carried out by the Photographer or by an auditor it appoints. An audit must be arranged with reasonable written notice, take place during normal business hours, be subject to appropriate confidentiality obligations and avoid unreasonable disruption to our business. Unless a regulator requires otherwise, or there has been a personal data breach affecting Photographer Personal Data, an audit may be requested no more than once in any 12-month period.",
    "For sub-processors, we may meet audit requests by providing the documentation that the sub-processor makes available to us, where we are permitted to share it.",
  ] },
  { title: "Liability and Governing Law", blocks: [
    "Each party's liability under this Schedule is subject to the Terms & Conditions. Nothing in this Schedule excludes or limits liability that cannot lawfully be excluded or limited, or affects the rights of data subjects under data protection law.",
    "This Schedule is governed by the laws of England and Wales.",
  ] },
  { title: "Versions and Changes", blocks: [
    "Each version of this Schedule has its own version reference, shown at the top of this page.",
    "The version accepted when an order is placed applies to that order. A later version applies to orders placed after it is published, and does not change the terms of an existing order unless the law requires it or the Photographer agrees.",
  ] },
  { title: "Contact", blocks: [
    "For questions about this Schedule, or to give instructions or make requests under it, please contact:",
    "**Tow Islam, trading as ORVELL Studio**\nCannon Street Road, London, E1 2LJ, United Kingdom\nEmail: hello@orvellstudio.com\nWebsite: https://orvellstudio.com",
  ] },
];
