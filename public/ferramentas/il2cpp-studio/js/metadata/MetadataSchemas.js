export function getMetadataSchema(version) {
  if (version >= 31) {
    return {
      version,
      label: `v${version} (Unity 6+)`,
      headerFields: getModernHeaderFields(),
      structSizes: {
        imageDefinition: 40,
        typeDefinition: 88,
        methodDefinition: 36,
        fieldDefinition: 12,
        parameterDefinition: 12
      },
      hasByrefTypeIndex: false,
      hasReturnParameterToken: true
    };
  }

  if (version >= 27) {
    return {
      version,
      label: `v${version} (Unity 2020.2 - 2023.x)`,
      headerFields: getModernHeaderFields(),
      structSizes: {
        imageDefinition: 40,
        typeDefinition: 88,
        methodDefinition: 32,
        fieldDefinition: 12,
        parameterDefinition: 12
      },
      hasByrefTypeIndex: false,
      hasReturnParameterToken: false
    };
  }

  return {
    version,
    label: `v${version} (Unity 2018 - 2020.1)`,
    headerFields: [
      'stringLiteral', 'stringLiteralData', 'string', 'events', 'properties',
      'methods', 'parameterDefaultValues', 'fieldDefaultValues',
      'fieldAndParameterDefaultValueData', 'fieldMarshaledSizes',
      'parameters', 'fields', 'genericParameters',
      'genericParameterConstraints', 'genericContainers', 'nestedTypes',
      'interfaces', 'vtableMethods', 'interfaceOffsets', 'typeDefinitions',
      'rgctxEntries', 'images', 'assemblies'
    ],
    structSizes: {
      imageDefinition: 40,
      typeDefinition: 92,
      methodDefinition: 32,
      fieldDefinition: 12,
      parameterDefinition: 12
    },
    hasByrefTypeIndex: true,
    hasReturnParameterToken: false
  };
}

function getModernHeaderFields() {
  return [
    'stringLiteral', 'stringLiteralData', 'string', 'events', 'properties',
    'methods', 'parameterDefaultValues', 'fieldDefaultValues',
    'fieldAndParameterDefaultValueData', 'fieldMarshaledSizes',
    'parameters', 'fields', 'genericParameters',
    'genericParameterConstraints', 'genericContainers', 'nestedTypes',
    'interfaces', 'vtableMethods', 'interfaceOffsets', 'typeDefinitions',
    'images', 'assemblies'
  ];
}
