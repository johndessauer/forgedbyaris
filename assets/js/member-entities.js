/* Buying entities saved on the member profile.
 * The profile page renders this list. ARIS Operator uses the same
 * shape when it fills an LOI. No network calls in this file. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof root !== 'undefined') root.ForgeMemberEntities = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var ENTITY_TYPES = ['LLC', 'Trust', 'Corporation', 'LP', 'Individual', 'Other'];
  var MAX_ENTITIES = 12;

  function clip(value, max) {
    return String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function digitsOnly(value) {
    return String(value || '').replace(/\D/g, '');
  }

  function formatPhone(digits) {
    var d = digits;
    if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1);
    if (d.length === 10) return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6);
    return digits;
  }

  function truthy(value) {
    return value === true || value === 1 || value === 'true' || value === '1';
  }

  function validateEntity(input) {
    var src = input || {};
    var name = clip(src.entity_name != null ? src.entity_name : src.entityName, 160);
    if (!name) return { error: 'Entity name is required.' };
    var type = clip(src.entity_type != null ? src.entity_type : src.entityType, 40);
    if (ENTITY_TYPES.indexOf(type) === -1) {
      return { error: 'Entity type must be LLC, Trust, Corporation, LP, Individual, or Other.' };
    }
    var street = clip(src.street_address != null ? src.street_address : src.streetAddress, 180);
    var city = clip(src.city, 80);
    var state = clip(src.state, 40).toUpperCase();
    var zip = clip(src.zip, 12);
    if (!street || !city || !state || !zip) {
      return { error: 'Mailing address needs a street, city, state, and ZIP.' };
    }
    if (!/^[A-Z]{2}$/.test(state)) return { error: 'State must be a 2-letter code.' };
    if (!/^\d{5}(-\d{4})?$/.test(zip)) return { error: 'ZIP must be 5 digits, or ZIP+4.' };
    var signerName = clip(src.signer_name != null ? src.signer_name : src.signerName, 120);
    var signerTitle = clip(src.signer_title != null ? src.signer_title : src.signerTitle, 80);
    if (!signerName || !signerTitle) return { error: 'Signer name and title are required.' };
    var email = clip(src.contact_email != null ? src.contact_email : src.contactEmail, 160).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Buyer contact email is not valid.' };
    var phoneRaw = clip(src.contact_phone != null ? src.contact_phone : src.contactPhone, 40);
    var phoneDigits = digitsOnly(phoneRaw);
    if (phoneDigits.length === 11 && phoneDigits.charAt(0) === '1') phoneDigits = phoneDigits.slice(1);
    if (phoneDigits.length !== 10) return { error: 'Buyer contact phone needs a 10-digit number.' };
    var formationRaw = clip(src.state_of_formation != null ? src.state_of_formation : src.stateOfFormation, 40);
    var formation = '';
    if (formationRaw) {
      formation = formationRaw.toUpperCase();
      if (!/^[A-Z]{2}$/.test(formation)) return { error: 'State of formation must be a 2-letter code.' };
    }
    return {
      fields: {
        entity_name: name,
        entity_type: type,
        street_address: street,
        city: city,
        state: state,
        zip: zip,
        signer_name: signerName,
        signer_title: signerTitle,
        contact_email: email,
        contact_phone: formatPhone(phoneDigits),
        state_of_formation: formation || null,
        is_default: truthy(src.is_default != null ? src.is_default : src.isDefault),
      },
    };
  }

  function mailingAddress(entity) {
    if (!entity) return '';
    var street = clip(entity.street_address, 180);
    var city = clip(entity.city, 80);
    var state = clip(entity.state, 40);
    var zip = clip(entity.zip, 12);
    var cityLine = [city, state].filter(Boolean).join(', ');
    if (zip) cityLine = cityLine ? cityLine + ' ' + zip : zip;
    return [street, cityLine].filter(Boolean).join(', ');
  }

  function selectBuyerEntity(entities, hint) {
    var list = (Array.isArray(entities) ? entities : []).filter(function (row) {
      return row && clip(row.entity_name, 160);
    });
    var named = clip(hint, 180).toLowerCase();
    if (named && named !== 'buyer') {
      var exact = list.filter(function (row) {
        return String(row.entity_name).toLowerCase() === named;
      });
      if (exact.length === 1) return exact[0];
      var partial = list.filter(function (row) {
        var name = String(row.entity_name).toLowerCase();
        return named.indexOf(name) !== -1 || name.indexOf(named) !== -1;
      });
      if (partial.length === 1) return partial[0];
    }
    for (var i = 0; i < list.length; i++) {
      if (list[i].is_default) return list[i];
    }
    return null;
  }

  function namesOf(entities) {
    return (Array.isArray(entities) ? entities : []).map(function (row) {
      return row && clip(row.entity_name, 160);
    }).filter(Boolean);
  }

  function renderEntityList(entities) {
    var list = Array.isArray(entities) ? entities : [];
    if (!list.length) {
      return '<div class="entity-empty" id="entity-empty">No buying entities yet. Add the LLC, trust, or name you want on your LOIs.</div>';
    }
    return list.map(function (entity) {
      var id = esc(entity.id || '');
      var mailing = mailingAddress(entity);
      var signer = clip(entity.signer_name, 120);
      if (entity.signer_title) signer += (signer ? ', ' : '') + clip(entity.signer_title, 80);
      var contact = [clip(entity.contact_email, 160), clip(entity.contact_phone, 40)].filter(Boolean).join(' · ');
      var formation = entity.state_of_formation
        ? '<div class="entity-line"><span>Formed</span> ' + esc(entity.state_of_formation) + '</div>'
        : '';
      var defaultBtn = entity.is_default
        ? ''
        : '<button type="button" class="profile-edit-btn entity-default-btn" data-entity-id="' + id + '">Set as default</button>';
      return '<article class="entity-card" data-entity-id="' + id + '">' +
        '<div class="entity-card-head"><h3 class="entity-name">' + esc(entity.entity_name) + '</h3>' +
        (entity.is_default ? '<span class="entity-default">Default</span>' : '') +
        '</div>' +
        '<div class="entity-type">' + esc(entity.entity_type || '') + '</div>' +
        (mailing ? '<div class="entity-line"><span>Mailing</span> ' + esc(mailing) + '</div>' : '') +
        (signer ? '<div class="entity-line"><span>Signer</span> ' + esc(signer) + '</div>' : '') +
        (contact ? '<div class="entity-line"><span>Contact</span> ' + esc(contact) + '</div>' : '') +
        formation +
        '<div class="entity-actions">' +
        '<button type="button" class="profile-edit-btn entity-edit" data-entity-id="' + id + '">Edit</button>' +
        defaultBtn +
        '<button type="button" class="profile-edit-btn entity-delete" data-entity-id="' + id + '">Delete</button>' +
        '</div></article>';
    }).join('');
  }

  return {
    ENTITY_TYPES: ENTITY_TYPES,
    MAX_ENTITIES: MAX_ENTITIES,
    validateEntity: validateEntity,
    mailingAddress: mailingAddress,
    selectBuyerEntity: selectBuyerEntity,
    namesOf: namesOf,
    renderEntityList: renderEntityList,
    formatPhone: formatPhone,
  };
});
